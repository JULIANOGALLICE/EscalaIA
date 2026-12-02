import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Sector,
  Employee,
  WeekScheduleResponse,
  MonthScheduleResponse,
  DailyAssignment,
  DayIndex,
  DAY_NAMES,
  DAY_SHORT_NAMES,
} from '../types';
import {
  ChevronLeft,
  ChevronRight,
  Search,
  RotateCcw,
  Sun,
  Calendar,
  ArrowRightLeft,
  Lock,
  Printer,
  Play,
  CalendarOff,
} from 'lucide-react';

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

interface ByEmployeeScheduleViewProps {
  cartorioName: string;
  sectors: Sector[];
  employees: Employee[];
  schedule: WeekScheduleResponse;
  isAdminUnlocked: boolean;
  adminPassword: string;
  onChangeWeek: (newWeekStart: string) => void;
  onRequireAuth: () => void;
  onRefresh: () => void;
  onNotify: (text: string, type?: 'info' | 'error') => void;
  onOpenDayView?: (dayIndex: DayIndex, weekStart?: string) => void;
}

export const ByEmployeeScheduleView: React.FC<ByEmployeeScheduleViewProps> = ({
  cartorioName,
  sectors,
  employees,
  schedule,
  isAdminUnlocked,
  adminPassword,
  onChangeWeek,
  onRequireAuth,
  onRefresh,
  onNotify,
  onOpenDayView,
}) => {
  const activeEmployees = useMemo(
    () =>
      employees
        .filter((e) => e.active)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })),
    [employees]
  );

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number>(
    activeEmployees[0]?.id || 0
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sectorFilter, setSectorFilter] = useState<number | 'ALL'>('ALL');
  const [busyDayIndex, setBusyDayIndex] = useState<string | null>(null);
  const [dragSourceDay, setDragSourceDay] = useState<DayIndex | null>(null);
  const [dragOverDay, setDragOverDay] = useState<DayIndex | null>(null);
  const [generatingWeek, setGeneratingWeek] = useState<boolean>(false);

  // Month schedule state for the employee's monthly summary & calendar
  const weekParts = schedule.week_start.split('-').map(Number);
  const [monthYear, setMonthYear] = useState<{ year: number; month: number }>({
    year: weekParts[0] || 2026,
    month: weekParts[1] || 11,
  });
  const [monthData, setMonthData] = useState<MonthScheduleResponse | null>(null);
  const [loadingMonth, setLoadingMonth] = useState<boolean>(false);

  useEffect(() => {
    const parts = schedule.week_start.split('-').map(Number);
    if (parts[0] && parts[1]) {
      setMonthYear({ year: parts[0], month: parts[1] });
    }
  }, [schedule.week_start]);

  const fetchEmployeeMonth = useCallback(async (y: number, m: number) => {
    setLoadingMonth(true);
    try {
      const res = await fetch(`/api/schedule/month?year=${y}&month=${m}`);
      if (res.ok) {
        const data: MonthScheduleResponse = await res.json();
        setMonthData(data);
      }
    } catch {
      // silent fallback
    } finally {
      setLoadingMonth(false);
    }
  }, []);

  useEffect(() => {
    fetchEmployeeMonth(monthYear.year, monthYear.month);
  }, [monthYear.year, monthYear.month, schedule.assignments, fetchEmployeeMonth]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeEmployees.filter((e) => {
      if (sectorFilter !== 'ALL' && e.primary_sector_id !== sectorFilter) return false;
      if (q && !e.name.toLowerCase().includes(q) && !e.role.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [activeEmployees, sectorFilter, searchQuery]);

  useEffect(() => {
    if (
      filteredEmployees.length > 0 &&
      !filteredEmployees.some((e) => e.id === selectedEmployeeId)
    ) {
      setSelectedEmployeeId(filteredEmployees[0].id);
    }
  }, [filteredEmployees, selectedEmployeeId]);

  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s])), [sectors]);
  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const selectedEmployee = useMemo(
    () =>
      employeeMap.get(selectedEmployeeId) ||
      filteredEmployees[0] ||
      activeEmployees[0] ||
      null,
    [employeeMap, selectedEmployeeId, filteredEmployees, activeEmployees]
  );

  const shiftWeek = (deltaWeeks: number) => {
    const [y, m, d] = schedule.week_start.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaWeeks * 7, 12, 0, 0));
    const ny = dt.getUTCFullYear();
    const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const nd = String(dt.getUTCDate()).padStart(2, '0');
    onChangeWeek(`${ny}-${nm}-${nd}`);
  };

  const shiftMonth = (deltaMonths: number) => {
    const dt = new Date(Date.UTC(monthYear.year, monthYear.month - 1 + deltaMonths, 1, 12, 0, 0));
    setMonthYear({ year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1 });
  };

  const handleGenerateWeek = async () => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    setGeneratingWeek(true);
    try {
      const res = await fetch('/api/schedule/generate-week', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({ week_start: schedule.week_start }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao gerar escala.');
      onNotify(data.message || 'Escala da semana gerada com sucesso.', 'info');
      onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Erro ao gerar escala.', 'error');
    } finally {
      setGeneratingWeek(false);
    }
  };

  // Weekly assignments for the selected employee (Mon..Sat)
  const employeeWeekAssignments = useMemo(() => {
    if (!selectedEmployee) return [];
    return schedule.days.map((day) => {
      const assign = schedule.assignments.find(
        (a) => a.employee_id === selectedEmployee.id && a.day_index === day.day_index
      );
      return { day, assign };
    });
  }, [schedule.days, schedule.assignments, selectedEmployee]);

  // Next 6 weeks cycle entry for selected employee
  const employeeNext6Weeks = useMemo(() => {
    if (!selectedEmployee) return [];
    return schedule.next_6_weeks_cycle.map((wk) => {
      const dayOffIdx = wk.employee_days_off[selectedEmployee.id];
      return {
        week_offset: wk.week_offset,
        week_start: wk.week_start,
        week_label: wk.week_label,
        day_off_name:
          typeof dayOffIdx === 'number' ? DAY_SHORT_NAMES[dayOffIdx] : '—',
      };
    });
  }, [schedule.next_6_weeks_cycle, selectedEmployee]);

  // Monthly assignments & totals for selected employee
  const employeeMonthSummary = useMemo(() => {
    if (!monthData || !selectedEmployee) {
      return {
        days: [] as {
          date_str: string;
          day_of_month: number;
          short_weekday: string;
          day_index: DayIndex;
          week_start: string;
          is_holiday: boolean;
          holiday_name: string | null;
          assignment: DailyAssignment | null;
        }[],
        workTitular: 0,
        assistCount: 0,
        offCount: 0,
        vacCount: 0,
      };
    }

    const assignMap = new Map<string, { assignment: DailyAssignment; week_start: string }>();
    for (const w of monthData.weeks) {
      for (const a of w.schedule.assignments) {
        if (a.employee_id === selectedEmployee.id) {
          assignMap.set(a.date_str, { assignment: a, week_start: w.week_start });
        }
      }
    }

    let workTitular = 0;
    let assistCount = 0;
    let offCount = 0;
    let vacCount = 0;

    const days = monthData.days.map((d) => {
      const found = assignMap.get(d.date_str);
      const a = found?.assignment || null;
      if (a) {
        if (a.status === 'TRABALHANDO') workTitular++;
        else if (a.status === 'ASSISTENCIA') assistCount++;
        else if (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA') offCount++;
        else if (a.status === 'FERIAS') vacCount++;
      }
      return {
        ...d,
        assignment: a,
      };
    });

    return {
      days,
      workTitular,
      assistCount,
      offCount,
      vacCount,
    };
  }, [monthData, selectedEmployee]);

  const handleUpdateDayAllocation = async (
    weekStart: string,
    dayIndex: DayIndex,
    target: { type: 'SECTOR'; sectorId: number } | { type: 'FOLGA' }
  ) => {
    if (!selectedEmployee) return;
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }

    const opKey = `${weekStart}_${dayIndex}`;
    setBusyDayIndex(opKey);
    try {
      let nextStatus: 'TRABALHANDO' | 'ASSISTENCIA' | 'FOLGA_TROCADA' = 'TRABALHANDO';
      let nextSectorId = selectedEmployee.primary_sector_id;
      let nextNote = '';
      let msg = '';

      if (target.type === 'FOLGA') {
        nextStatus = 'FOLGA_TROCADA';
        nextSectorId = selectedEmployee.primary_sector_id;
        nextNote = 'Folga definida na visão Por Funcionário';
        msg = `${selectedEmployee.name} colocado(a) de Folga em ${DAY_SHORT_NAMES[dayIndex]}.`;
      } else {
        const sec = sectorMap.get(target.sectorId);
        const isPrimary = target.sectorId === selectedEmployee.primary_sector_id;
        nextStatus = isPrimary ? 'TRABALHANDO' : 'ASSISTENCIA';
        nextSectorId = target.sectorId;
        const prioIdx = (selectedEmployee.secondary_sector_ids || []).indexOf(target.sectorId);
        nextNote = isPrimary
          ? 'Setor titular via visão Por Funcionário'
          : prioIdx >= 0
            ? `Assistência (${prioIdx + 1}ª ajuda) em ${sec?.code || ''}`
            : `Assistência em ${sec?.code || ''}`;
        msg = isPrimary
          ? `${selectedEmployee.name} em ${sec?.name || ''} (Titular) na ${DAY_SHORT_NAMES[dayIndex]}.`
          : `${selectedEmployee.name} em assistência para ${sec?.name || ''} na ${DAY_SHORT_NAMES[dayIndex]}.`;
      }

      const res = await fetch('/api/schedule/override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: weekStart,
          day_index: dayIndex,
          employee_id: selectedEmployee.id,
          status: nextStatus,
          assigned_sector_id: nextSectorId,
          note: nextNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao atualizar dia.');
      onNotify(msg, 'info');
      onRefresh();
      fetchEmployeeMonth(monthYear.year, monthYear.month);
    } catch (err: any) {
      onNotify(err.message || 'Erro ao atualizar escala.', 'error');
    } finally {
      setBusyDayIndex(null);
    }
  };

  const handleSwapEmployeeDays = async (firstDay: DayIndex, secondDay: DayIndex) => {
    if (!selectedEmployee || firstDay === secondDay) return;
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }

    setBusyDayIndex(`${schedule.week_start}_${secondDay}`);
    try {
      const res = await fetch('/api/schedule/quick-swap-cells', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: schedule.week_start,
          first: { employee_id: selectedEmployee.id, day_index: firstDay },
          second: { employee_id: selectedEmployee.id, day_index: secondDay },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao trocar dias.');
      onNotify(
        `Dias ${DAY_SHORT_NAMES[firstDay]} e ${DAY_SHORT_NAMES[secondDay]} de ${selectedEmployee.name} trocados com sucesso.`,
        'info'
      );
      onRefresh();
      fetchEmployeeMonth(monthYear.year, monthYear.month);
    } catch (err: any) {
      onNotify(err.message || 'Erro ao trocar dias.', 'error');
    } finally {
      setBusyDayIndex(null);
    }
  };

  const handleResetDay = async (weekStart: string, dayIndex: DayIndex) => {
    if (!selectedEmployee) return;
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    setBusyDayIndex(`${weekStart}_${dayIndex}`);
    try {
      const res = await fetch('/api/schedule/clear-override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: weekStart,
          day_index: dayIndex,
          employee_id: selectedEmployee.id,
        }),
      });
      if (!res.ok) throw new Error('Erro ao restaurar ciclo.');
      onNotify(
        `${selectedEmployee.name} (${DAY_SHORT_NAMES[dayIndex]}) voltou ao ciclo automático.`,
        'info'
      );
      onRefresh();
      fetchEmployeeMonth(monthYear.year, monthYear.month);
    } catch (err: any) {
      onNotify(err.message || 'Erro ao restaurar ciclo.', 'error');
    } finally {
      setBusyDayIndex(null);
    }
  };

  if (!selectedEmployee) return null;

  const primarySector = sectorMap.get(selectedEmployee.primary_sector_id);
  const partner = selectedEmployee.paired_employee_id
    ? employeeMap.get(selectedEmployee.paired_employee_id)
    : null;

  return (
    <div className="space-y-4">
      {/* Print Header */}
      <div className="print-only border-b-2 border-slate-900 pb-3 mb-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold text-slate-600">{cartorioName}</div>
            <h1 className="text-lg font-bold text-slate-900">
              Ficha de Escala Individual — {selectedEmployee.name}
            </h1>
            <div className="text-xs text-slate-600 mt-0.5">
              Setor Titular: {primarySector?.name} ({primarySector?.code}) · Semana{' '}
              {schedule.days[0]?.short_date} a {schedule.days[5]?.short_date}
            </div>
          </div>
          <div className="text-right text-[10px] text-slate-500 font-mono tabular-nums">
            Impresso em {new Date().toLocaleDateString('pt-BR')}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Sidebar: Searchable A-Z Employee List */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
          <div className="p-3.5 border-b border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold text-slate-900">
                Funcionários (A–Z)
              </h2>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {filteredEmployees.length} pess.
              </span>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nome ou cargo..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900"
              />
            </div>

            <select
              value={sectorFilter}
              onChange={(e) =>
                setSectorFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
              }
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900"
            >
              <option value="ALL">Todos os Setores</option>
              {sectors.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-[620px] overflow-y-auto divide-y divide-slate-100">
            {filteredEmployees.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Nenhum colaborador encontrado.
              </div>
            ) : (
              filteredEmployees.map((emp) => {
                const isSelected = emp.id === selectedEmployee.id;
                const pSec = sectorMap.get(emp.primary_sector_id);
                const empOffAssign = schedule.assignments.find(
                  (a) =>
                    a.employee_id === emp.id &&
                    (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA')
                );
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => setSelectedEmployeeId(emp.id)}
                    className={`w-full text-left px-3.5 py-2.5 transition-colors flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{emp.name}</div>
                      <div
                        className={`text-[11px] flex items-center gap-1.5 mt-0.5 ${
                          isSelected ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: pSec?.color_hex }}
                        />
                        <span>{pSec?.code}</span>
                        {emp.can_sign && (
                          <>
                            <span>·</span>
                            <span className={isSelected ? 'text-emerald-300' : 'text-indigo-700'}>
                              Assina
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {schedule.is_scheduled && empOffAssign && (
                      <span
                        className={`text-[10px] font-mono tabular-nums shrink-0 ${
                          isSelected ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        Folga: {DAY_SHORT_NAMES[empOffAssign.day_index]}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Main Panel: Selected Employee's Editable Week + Monthly Calendar + Next 6 Weeks */}
        <div className="lg:col-span-9 space-y-4">
          {/* Employee Profile & Week Navigation Card */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="w-3 h-3 rounded-xs shrink-0"
                    style={{ backgroundColor: primarySector?.color_hex }}
                  />
                  <h2 className="text-lg font-bold text-slate-900 font-display">
                    {selectedEmployee.name}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 mt-1">
                  <span>{selectedEmployee.role}</span>
                  <span>·</span>
                  <span>
                    Titular: <strong className="text-slate-900">{primarySector?.name}</strong> (
                    {primarySector?.code})
                  </span>
                  {selectedEmployee.can_sign && (
                    <>
                      <span>·</span>
                      <span className="font-semibold text-indigo-700">Escrevente que assina</span>
                    </>
                  )}
                  {selectedEmployee.secondary_sector_ids.length > 0 && (
                    <>
                      <span>·</span>
                      <span>
                        Prioridades de Ajuda:{' '}
                        <strong className="text-slate-900">
                          {selectedEmployee.secondary_sector_ids
                            .map((sid, idx) => `${idx + 1}ª ${sectorMap.get(sid)?.name || ''}`)
                            .join(' / ')}
                        </strong>
                      </span>
                    </>
                  )}
                  {partner && (
                    <>
                      <span>·</span>
                      <span>
                        Dupla de folga: <strong className="text-slate-900">{partner.name}</strong>
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => shiftWeek(-1)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Sem. Anterior
                </button>
                <div className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                  {schedule.days[0]?.short_date} — {schedule.days[5]?.short_date}
                </div>
                <button
                  type="button"
                  onClick={() => shiftWeek(1)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Próxima Sem.
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir Ficha
                </button>
              </div>
            </div>
          </div>

          {/* 1. EDITABLE CURRENT WEEK (Monday..Saturday) */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Semana Atual ({schedule.days[0]?.short_date} a {schedule.days[5]?.short_date})
                </h3>
                <p className="text-xs text-slate-500">
                  Altere o setor ou marque folga em qualquer dia abaixo, ou arraste um cartão de um dia para outro para mover a folga da semana.
                </p>
              </div>
              {!isAdminUnlocked && (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 underline whitespace-nowrap no-print"
                >
                  <Lock className="w-3 h-3" /> Desbloquear edição
                </button>
              )}
            </div>

            {!schedule.is_scheduled ? (
              <div className="py-8 text-center space-y-3">
                <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 mx-auto flex items-center justify-center">
                  <CalendarOff className="w-5 h-5" />
                </div>
                <div className="text-xs text-slate-600">
                  A escala desta semana ainda não foi gerada.
                </div>
                <button
                  type="button"
                  disabled={generatingWeek}
                  onClick={handleGenerateWeek}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  {generatingWeek ? 'Gerando...' : 'Gerar Escala da Semana (Ciclo)'}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
                {employeeWeekAssignments.map(({ day, assign }) => {
                  if (!assign) return null;
                  const isBusy = busyDayIndex === `${schedule.week_start}_${day.day_index}`;
                  const isHol = day.is_holiday || assign.status === 'FERIADO';
                  const isVac = assign.status === 'FERIAS';
                  const isOff =
                    assign.status === 'FOLGA_CICLO' || assign.status === 'FOLGA_TROCADA';
                  const assignedSec = sectorMap.get(assign.assigned_sector_id);
                  const isDropTarget = dragOverDay === day.day_index;

                  return (
                    <div
                      key={day.day_index}
                      draggable={!isHol && !isVac && !isBusy}
                      onDragStart={() => setDragSourceDay(day.day_index)}
                      onDragEnd={() => {
                        setDragSourceDay(null);
                        setDragOverDay(null);
                      }}
                      onDragOver={(e) => {
                        if (!isHol && !isVac) {
                          e.preventDefault();
                          if (dragOverDay !== day.day_index) setDragOverDay(day.day_index);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverDay === day.day_index) setDragOverDay(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverDay(null);
                        if (dragSourceDay !== null && dragSourceDay !== day.day_index) {
                          handleSwapEmployeeDays(dragSourceDay, day.day_index);
                        }
                        setDragSourceDay(null);
                      }}
                      className={`p-3 rounded-xl border transition-all flex flex-col justify-between min-h-[148px] ${
                        isDropTarget
                          ? 'border-slate-900 ring-2 ring-slate-900/20 bg-slate-100'
                          : isHol
                            ? 'bg-sky-50 border-sky-200'
                            : isVac
                              ? 'bg-amber-50 border-amber-200'
                              : isOff
                                ? 'bg-slate-100 border-slate-300'
                                : assign.is_assistance
                                  ? 'bg-amber-50/40 border-amber-300'
                                  : 'bg-white border-slate-200'
                      } ${!isHol && !isVac && !isBusy ? 'cursor-grab active:cursor-grabbing' : ''}`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1 pb-2 border-b border-slate-200/70">
                          <button
                            type="button"
                            onClick={() => onOpenDayView?.(day.day_index)}
                            className="text-xs font-bold text-slate-900 hover:underline"
                          >
                            {DAY_NAMES[day.day_index]}
                          </button>
                          <span className="text-[11px] font-mono tabular-nums text-slate-500">
                            {day.short_date}
                          </span>
                        </div>

                        <div className="mt-2.5">
                          {isHol ? (
                            <div>
                              <div className="text-xs font-bold text-sky-900">FERIADO</div>
                              <div className="text-[11px] text-sky-700 mt-0.5">
                                {day.holiday_name}
                              </div>
                            </div>
                          ) : isVac ? (
                            <div>
                              <div className="text-xs font-bold text-amber-900">EM FÉRIAS</div>
                              <div className="text-[11px] text-amber-800 mt-0.5">{assign.note}</div>
                            </div>
                          ) : isOff ? (
                            <div>
                              <div className="inline-flex items-center gap-1 text-xs font-bold text-slate-900">
                                <Sun className="w-3.5 h-3.5 text-slate-600" />
                                FOLGA
                              </div>
                              <div className="text-[11px] text-slate-600 mt-0.5">
                                {assign.is_override ? 'Ajustada manualmente' : 'Folga do ciclo'}
                              </div>
                            </div>
                          ) : (
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                                  style={{ backgroundColor: assignedSec?.color_hex }}
                                />
                                <span className="text-xs font-bold text-slate-900 truncate">
                                  {assignedSec?.name}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-600 mt-0.5">
                                {assign.is_assistance
                                  ? `Assistência (${assignedSec?.code})`
                                  : 'Setor Titular'}
                                {assign.is_override ? ' · Manual' : ''}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Quick Change Selector */}
                      {!isHol && !isVac && (
                        <div className="mt-3 pt-2 border-t border-slate-200/70 flex items-center gap-1 no-print">
                          <select
                            aria-label={`Alterar ${DAY_NAMES[day.day_index]}`}
                            disabled={isBusy}
                            value={isOff ? 'FOLGA' : String(assign.assigned_sector_id)}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === 'FOLGA') {
                                handleUpdateDayAllocation(schedule.week_start, day.day_index, {
                                  type: 'FOLGA',
                                });
                              } else {
                                handleUpdateDayAllocation(schedule.week_start, day.day_index, {
                                  type: 'SECTOR',
                                  sectorId: Number(val),
                                });
                              }
                            }}
                            className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-white border border-slate-200 rounded text-slate-800 focus:outline-none focus:border-slate-900"
                          >
                            {sectors.map((s) => (
                              <option key={s.id} value={String(s.id)}>
                                {s.id === selectedEmployee.primary_sector_id
                                  ? `${s.code} — ${s.name} (Titular)`
                                  : `Ajuda → ${s.code} (${s.name})`}
                              </option>
                            ))}
                            <option value="FOLGA">Folga no Dia</option>
                          </select>

                          {assign.is_override && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleResetDay(schedule.week_start, day.day_index)}
                              title="Voltar ao ciclo automático"
                              className="p-1 text-amber-700 hover:text-amber-950 rounded hover:bg-amber-50 shrink-0"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. MONTHLY SUMMARY & CALENDAR OF THIS EMPLOYEE */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Resumo e Calendário Mensal de {selectedEmployee.name.split(' ')[0]} —{' '}
                  {MONTH_NAMES_PT[monthYear.month - 1]} {monthYear.year}
                </h3>
                <p className="text-xs text-slate-500">
                  Totais acumulados no mês e atuação dia a dia (clique em qualquer dia útil para mudar o setor ou dar folga).
                </p>
              </div>

              <div className="flex items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-bold text-slate-900 min-w-[115px] text-center">
                  {MONTH_NAMES_PT[monthYear.month - 1]} {monthYear.year}
                </span>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* 4 Monthly KPI Counters */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Dias no Setor Titular</div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {employeeMonthSummary.workTitular}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Assistências em Outros Setores</div>
                <div className="text-lg font-bold font-mono tabular-nums text-amber-800 mt-0.5">
                  {employeeMonthSummary.assistCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Folgas no Mês</div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {employeeMonthSummary.offCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Dias em Férias</div>
                <div className="text-lg font-bold font-mono tabular-nums text-amber-900 mt-0.5">
                  {employeeMonthSummary.vacCount}
                </div>
              </div>
            </div>

            {/* Compact Day-by-Day Monthly Grid for the Selected Employee */}
            {loadingMonth ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Carregando calendário mensal do colaborador...
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                {employeeMonthSummary.days.map((d) => {
                  const a = d.assignment;
                  const isHol = d.is_holiday || a?.status === 'FERIADO';
                  const isVac = a?.status === 'FERIAS';
                  const isUnsched = !a || a.status === 'SEM_ESCALA';
                  const isOff = a?.status === 'FOLGA_CICLO' || a?.status === 'FOLGA_TROCADA';
                  const sec = a ? sectorMap.get(a.assigned_sector_id) : null;
                  const isBusy = busyDayIndex === `${d.week_start}_${d.day_index}`;

                  return (
                    <div
                      key={d.date_str}
                      className={`p-2 rounded-lg border text-xs ${
                        isHol
                          ? 'bg-sky-50 border-sky-200 text-sky-900'
                          : isVac
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : isUnsched
                              ? 'bg-slate-50 border-dashed border-slate-200 text-slate-400'
                              : isOff
                                ? 'bg-slate-100 border-slate-300 text-slate-900'
                                : a?.is_assistance
                                  ? 'bg-amber-50/50 border-amber-300 text-slate-900'
                                  : 'bg-white border-slate-200 text-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px]">
                        <span className="font-bold">
                          {d.short_weekday.slice(0, 3)} {String(d.day_of_month).padStart(2, '0')}
                        </span>
                        {a?.is_override && <span className="font-bold text-slate-700">*</span>}
                      </div>

                      <div className="mt-1">
                        {isHol ? (
                          <div className="text-[10px] font-semibold truncate">
                            Feriado · {d.holiday_name}
                          </div>
                        ) : isVac ? (
                          <div className="text-[10px] font-semibold">Férias</div>
                        ) : isUnsched ? (
                          <div className="text-[10px]">Sem escala</div>
                        ) : (
                          <select
                            aria-label={`Dia ${d.day_of_month}`}
                            disabled={isBusy}
                            value={isOff ? 'FOLGA' : String(a.assigned_sector_id)}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === 'FOLGA') {
                                handleUpdateDayAllocation(d.week_start, d.day_index, {
                                  type: 'FOLGA',
                                });
                              } else {
                                handleUpdateDayAllocation(d.week_start, d.day_index, {
                                  type: 'SECTOR',
                                  sectorId: Number(val),
                                });
                              }
                            }}
                            className="w-full mt-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-white border border-slate-200 rounded text-slate-800 focus:outline-none"
                          >
                            {sectors.map((s) => (
                              <option key={s.id} value={String(s.id)}>
                                {s.id === selectedEmployee.primary_sector_id
                                  ? `${s.code} (Titular)`
                                  : `Ajuda → ${s.code}`}
                              </option>
                            ))}
                            <option value="FOLGA">FOLGA</option>
                          </select>
                        )}
                      </div>
                      {!isHol && !isVac && !isUnsched && sec && !isOff && (
                        <div className="mt-0.5 text-[10px] text-slate-500 truncate">
                          {a.is_assistance ? `Apoio em ${sec.name}` : sec.name}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. NEXT 6 WEEKS ROTATION PREVIEW FOR THIS EMPLOYEE */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Próximas 6 Semanas no Ciclo Rotativo (Seg → Sáb)
                </h3>
                <p className="text-xs text-slate-500">
                  Projeção automática da folga semanal de {selectedEmployee.name.split(' ')[0]}. Clique em qualquer semana para carregá-la.
                </p>
              </div>
              <ArrowRightLeft className="w-4 h-4 text-slate-400 shrink-0" />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {employeeNext6Weeks.map((wk, idx) => {
                const isCurrentWeek = wk.week_start === schedule.week_start;
                return (
                  <button
                    key={wk.week_start}
                    type="button"
                    onClick={() => onChangeWeek(wk.week_start)}
                    className={`text-left p-3 rounded-lg border transition-colors ${
                      isCurrentWeek
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums opacity-75">
                      <span>Sem +{idx}</span>
                      <span>{wk.week_label}</span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      <span className="text-xs font-bold">
                        Folga: {wk.day_off_name}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
