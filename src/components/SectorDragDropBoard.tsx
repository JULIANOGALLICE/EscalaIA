import React, { useState, useMemo, useEffect } from 'react';
import {
  Sector,
  Employee,
  WeekScheduleResponse,
  DailyAssignment,
  DayIndex,
  DAY_NAMES,
} from '../types';
import {
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Search,
  Trash2,
  Printer,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  Lock,
  CalendarOff,
  Sun,
  ArrowRightLeft,
  Play,
} from 'lucide-react';

interface SectorDragDropBoardProps {
  cartorioName: string;
  sectors: Sector[];
  employees: Employee[];
  schedule: WeekScheduleResponse;
  isAdminUnlocked: boolean;
  adminPassword: string;
  initialDayIndex?: DayIndex;
  onChangeWeek: (newWeekStart: string) => void;
  onRequireAuth: () => void;
  onRefresh: () => void;
  onNotify: (text: string, type?: 'info' | 'error') => void;
  onOpenClearModal: () => void;
}

export const SectorDragDropBoard: React.FC<SectorDragDropBoardProps> = ({
  cartorioName,
  sectors,
  employees,
  schedule,
  isAdminUnlocked,
  adminPassword,
  initialDayIndex,
  onChangeWeek,
  onRequireAuth,
  onRefresh,
  onNotify,
  onOpenClearModal,
}) => {
  const [selectedDayIndex, setSelectedDayIndex] = useState<DayIndex>(initialDayIndex ?? 0);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [draggingEmployeeId, setDraggingEmployeeId] = useState<number | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);
  const [busyEmployeeId, setBusyEmployeeId] = useState<number | null>(null);
  const [generatingWeek, setGeneratingWeek] = useState<boolean>(false);

  useEffect(() => {
    if (typeof initialDayIndex === 'number') {
      setSelectedDayIndex(initialDayIndex);
    }
  }, [initialDayIndex]);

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
      if (!res.ok) throw new Error(data.error || 'Erro ao gerar escala da semana.');
      onNotify(data.message || 'Escala da semana gerada com sucesso.', 'info');
      onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Erro ao gerar escala da semana.', 'error');
    } finally {
      setGeneratingWeek(false);
    }
  };

  // If the currently selected day becomes invalid when switching weeks, keep selection valid
  useEffect(() => {
    const dayObj = schedule.days.find((d) => d.day_index === selectedDayIndex);
    if (!dayObj && schedule.days.length > 0) {
      setSelectedDayIndex(0);
    }
  }, [schedule.week_start, schedule.days, selectedDayIndex]);

  const sectorMap = useMemo(() => {
    const m = new Map<number, Sector>();
    sectors.forEach((s) => m.set(s.id, s));
    return m;
  }, [sectors]);

  const employeeMap = useMemo(() => {
    const m = new Map<number, Employee>();
    employees.forEach((e) => m.set(e.id, e));
    return m;
  }, [employees]);

  const activeDay = useMemo(
    () => schedule.days.find((d) => d.day_index === selectedDayIndex) || schedule.days[0],
    [schedule.days, selectedDayIndex]
  );

  // Compute quick health indicators for each of the 6 days
  const daySummaries = useMemo(() => {
    return schedule.days.map((day) => {
      const metrics = schedule.sector_metrics.filter((m) => m.day_index === day.day_index);
      const criticalCount = metrics.filter((m) => m.status === 'CRITICO').length;
      const missingSigners = metrics.filter((m) => m.missing_signer).length;
      const workingCount = schedule.assignments.filter(
        (a) =>
          a.day_index === day.day_index &&
          (a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA')
      ).length;
      return {
        ...day,
        criticalCount,
        missingSigners,
        workingCount,
      };
    });
  }, [schedule]);

  const dayAssignments = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return schedule.assignments
      .filter((a) => {
        if (a.day_index !== selectedDayIndex) return false;
        if (!q) return true;
        const secName = sectorMap.get(a.assigned_sector_id)?.name.toLowerCase() || '';
        const primName = sectorMap.get(a.primary_sector_id)?.name.toLowerCase() || '';
        return (
          a.employee_name.toLowerCase().includes(q) ||
          a.employee_role.toLowerCase().includes(q) ||
          secName.includes(q) ||
          primName.includes(q)
        );
      })
      .sort((a, b) => a.employee_name.localeCompare(b.employee_name, 'pt-BR', { sensitivity: 'base' }));
  }, [schedule.assignments, selectedDayIndex, searchTerm, sectorMap]);

  const assignmentsBySector = useMemo(() => {
    const map = new Map<number, DailyAssignment[]>();
    sectors.forEach((s) => map.set(s.id, []));
    for (const a of dayAssignments) {
      if (a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA') {
        const list = map.get(a.assigned_sector_id) || [];
        list.push(a);
        map.set(a.assigned_sector_id, list);
      }
    }
    return map;
  }, [dayAssignments, sectors]);

  // Titulares of a sector who are working in ANOTHER sector today
  const inOtherSectorByPrimary = useMemo(() => {
    const map = new Map<number, DailyAssignment[]>();
    sectors.forEach((s) => map.set(s.id, []));
    for (const a of dayAssignments) {
      if (
        (a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA') &&
        a.assigned_sector_id !== a.primary_sector_id
      ) {
        const list = map.get(a.primary_sector_id) || [];
        list.push(a);
        map.set(a.primary_sector_id, list);
      }
    }
    return map;
  }, [dayAssignments, sectors]);

  // Titulares of a sector who are ON FOLGA today
  const dayOffByPrimarySector = useMemo(() => {
    const map = new Map<number, DailyAssignment[]>();
    sectors.forEach((s) => map.set(s.id, []));
    for (const a of dayAssignments) {
      if (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA') {
        const list = map.get(a.primary_sector_id) || [];
        list.push(a);
        map.set(a.primary_sector_id, list);
      }
    }
    return map;
  }, [dayAssignments, sectors]);

  const dayOffAssignments = useMemo(() => {
    return dayAssignments.filter(
      (a) => a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA'
    );
  }, [dayAssignments]);

  const vacationAssignments = useMemo(() => {
    return dayAssignments.filter((a) => a.status === 'FERIAS');
  }, [dayAssignments]);

  const dayMetricsBySector = useMemo(() => {
    const map = new Map<number, (typeof schedule.sector_metrics)[number]>();
    schedule.sector_metrics
      .filter((m) => m.day_index === selectedDayIndex)
      .forEach((m) => map.set(m.sector_id, m));
    return map;
  }, [schedule.sector_metrics, selectedDayIndex]);

  const shiftWeek = (deltaDays: number) => {
    const [y, m, d] = schedule.week_start.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
    const nextIso = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
      dt.getUTCDate()
    ).padStart(2, '0')}`;
    onChangeWeek(nextIso);
  };

  const executeMove = async (
    employeeId: number,
    target: { type: 'SECTOR'; sectorId: number } | { type: 'FOLGA' }
  ) => {
    if (activeDay?.is_holiday) {
      onNotify(`Serventia fechada por feriado (${activeDay.holiday_name}).`, 'error');
      return;
    }

    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }

    const assignment = schedule.assignments.find(
      (a) => a.day_index === selectedDayIndex && a.employee_id === employeeId
    );
    const employee = employeeMap.get(employeeId);
    if (!assignment || !employee) return;

    if (assignment.status === 'FERIAS') {
      onNotify(`${employee.name} está de férias nesta data e não pode ser realocado.`, 'error');
      return;
    }

    // Check if no-op
    if (
      target.type === 'FOLGA' &&
      (assignment.status === 'FOLGA_CICLO' || assignment.status === 'FOLGA_TROCADA')
    ) {
      return;
    }
    if (
      target.type === 'SECTOR' &&
      (assignment.status === 'TRABALHANDO' || assignment.status === 'ASSISTENCIA') &&
      assignment.assigned_sector_id === target.sectorId
    ) {
      return;
    }

    let nextStatus: 'TRABALHANDO' | 'ASSISTENCIA' | 'FOLGA_TROCADA' = 'TRABALHANDO';
    let nextSectorId = employee.primary_sector_id;
    let nextNote = '';
    let successMsg = '';

    if (target.type === 'FOLGA') {
      nextStatus = 'FOLGA_TROCADA';
      nextSectorId = employee.primary_sector_id;
      nextNote = 'Movido para folga no quadro de setores';
      successMsg = `${employee.name} movido(a) para Folga (${DAY_NAMES[selectedDayIndex]}).`;
    } else {
      const targetSector = sectorMap.get(target.sectorId);
      const isPrimary = target.sectorId === employee.primary_sector_id;
      nextStatus = isPrimary ? 'TRABALHANDO' : 'ASSISTENCIA';
      nextSectorId = target.sectorId;
      if (isPrimary) {
        nextNote = 'Alocado no setor titular via arrastar';
        successMsg = `${employee.name} alocado(a) no setor titular ${targetSector?.name || ''}.`;
      } else {
        const priorityIdx = (employee.secondary_sector_ids || []).indexOf(target.sectorId);
        nextNote =
          priorityIdx >= 0
            ? `Assistência (${priorityIdx + 1}ª prioridade) via quadro de setores`
            : `Assistência em ${targetSector?.name || 'setor'} via quadro de setores`;
        successMsg = `${employee.name} movido(a) para assistência em ${targetSector?.name || ''}.`;
      }
    }

    setBusyEmployeeId(employeeId);
    try {
      const res = await fetch('/api/schedule/override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: schedule.week_start,
          day_index: selectedDayIndex,
          employee_id: employeeId,
          status: nextStatus,
          assigned_sector_id: nextSectorId,
          note: nextNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao mover colaborador.');
      }
      onNotify(successMsg, 'info');
      onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Erro ao mover colaborador.', 'error');
    } finally {
      setBusyEmployeeId(null);
    }
  };

  const handleResetCardToCycle = async (employeeId: number, employeeName: string) => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    setBusyEmployeeId(employeeId);
    try {
      const res = await fetch('/api/schedule/clear-override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: schedule.week_start,
          day_index: selectedDayIndex,
          employee_id: employeeId,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Erro ao restaurar ciclo.');
      }
      onNotify(`${employeeName} retornou ao ciclo automático.`, 'info');
      onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Erro ao restaurar ciclo.', 'error');
    } finally {
      setBusyEmployeeId(null);
    }
  };

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, employeeId: number) => {
    setDraggingEmployeeId(employeeId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(employeeId));
  };

  const handleDragEnd = () => {
    setDraggingEmployeeId(null);
    setDragOverTarget(null);
  };

  const handleDragOverColumn = (e: React.DragEvent<HTMLDivElement>, targetKey: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverTarget !== targetKey) {
      setDragOverTarget(targetKey);
    }
  };

  const handleDropOnSector = (e: React.DragEvent<HTMLDivElement>, sectorId: number) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData('text/plain');
    const empId = Number(raw) || draggingEmployeeId;
    setDraggingEmployeeId(null);
    setDragOverTarget(null);
    if (empId) {
      executeMove(empId, { type: 'SECTOR', sectorId });
    }
  };

  const handleDropOnFolga = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData('text/plain');
    const empId = Number(raw) || draggingEmployeeId;
    setDraggingEmployeeId(null);
    setDragOverTarget(null);
    if (empId) {
      executeMove(empId, { type: 'FOLGA' });
    }
  };

  const renderEmployeeCard = (assignment: DailyAssignment, inFolgaColumn: boolean) => {
    const emp = employeeMap.get(assignment.employee_id);
    const primarySector = sectorMap.get(assignment.primary_sector_id);
    const isBusy = busyEmployeeId === assignment.employee_id;
    const isDragging = draggingEmployeeId === assignment.employee_id;

    const currentSelectValue = inFolgaColumn ? 'FOLGA' : String(assignment.assigned_sector_id);
    const priorityIdx =
      assignment.status === 'ASSISTENCIA' && emp
        ? (emp.secondary_sector_ids || []).indexOf(assignment.assigned_sector_id)
        : -1;

    const backupPreview =
      emp && emp.secondary_sector_ids.length > 0
        ? emp.secondary_sector_ids
            .slice(0, 3)
            .map((sid, idx) => `${idx + 1}º ${sectorMap.get(sid)?.code || '?'}`)
            .join(' · ')
        : null;

    return (
      <div
        key={assignment.employee_id}
        draggable={!isBusy}
        onDragStart={(e) => handleDragStart(e, assignment.employee_id)}
        onDragEnd={handleDragEnd}
        className={`group rounded-lg border bg-white p-2.5 transition-all select-none ${
          isDragging
            ? 'opacity-45 border-slate-900 ring-1 ring-slate-900'
            : assignment.status === 'ASSISTENCIA'
              ? 'border-amber-300 bg-amber-50/40 hover:border-amber-400'
              : assignment.is_override
                ? 'border-slate-300 hover:border-slate-500'
                : 'border-slate-200 hover:border-slate-400'
        } ${isBusy ? 'opacity-60 pointer-events-none' : 'cursor-grab active:cursor-grabbing'}`}
      >
        <div className="flex items-start gap-2">
          <GripVertical className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-600 shrink-0 mt-0.5 no-print" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-semibold text-slate-900 truncate">
                {assignment.employee_name}
              </span>
              {assignment.can_sign && (
                <span className="text-[10px] font-bold text-emerald-700 shrink-0">Assina</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px] text-slate-500">
              {inFolgaColumn ? (
                <>
                  <span>Titular: {primarySector?.code || '—'}</span>
                  <span className="text-slate-400">·</span>
                  <span className="font-medium text-slate-700">
                    {assignment.status === 'FOLGA_TROCADA' ? 'Folga ajustada' : 'Folga do ciclo'}
                  </span>
                </>
              ) : assignment.status === 'ASSISTENCIA' ? (
                <span className="font-medium text-amber-800">
                  De {primarySector?.code || '—'} · Assistência
                  {priorityIdx >= 0 ? ` (${priorityIdx + 1}ª ajuda)` : ''}
                </span>
              ) : (
                <span className="truncate">{assignment.employee_role}</span>
              )}
            </div>

            {backupPreview && !inFolgaColumn && (
              <div className="text-[10px] text-slate-400 mt-1 truncate">
                Ajuda: {backupPreview}
              </div>
            )}

            {/* Quick move dropdown & reset-to-cycle control for touch/click convenience */}
            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5 no-print">
              <select
                aria-label={`Mover ${assignment.employee_name} para outro setor`}
                value={currentSelectValue}
                disabled={isBusy}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'FOLGA') {
                    executeMove(assignment.employee_id, { type: 'FOLGA' });
                  } else {
                    executeMove(assignment.employee_id, {
                      type: 'SECTOR',
                      sectorId: Number(val),
                    });
                  }
                }}
                onMouseDown={(e) => e.stopPropagation()}
                className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-slate-50 border border-slate-200 rounded text-slate-700 focus:outline-none focus:border-slate-900 cursor-pointer"
              >
                {sectors.map((sec) => (
                  <option key={sec.id} value={String(sec.id)}>
                    {sec.id === assignment.primary_sector_id
                      ? `${sec.name} (Titular)`
                      : `Ajudar em ${sec.name}`}
                  </option>
                ))}
                <option value="FOLGA">Folga do Dia</option>
              </select>

              {assignment.is_override && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleResetCardToCycle(assignment.employee_id, assignment.employee_name);
                  }}
                  title="Desfazer ajuste manual deste dia e voltar ao ciclo"
                  className="p-1 text-amber-700 hover:text-amber-900 hover:bg-amber-50 rounded transition-colors shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Print-Only Header */}
      <div className="print-only border-b-2 border-slate-900 pb-3 mb-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold text-slate-600">{cartorioName}</div>
            <h1 className="text-lg font-bold text-slate-900">
              Alocação por Setor — {DAY_NAMES[selectedDayIndex]} ({activeDay?.short_date})
            </h1>
            <div className="text-xs text-slate-600 mt-0.5">
              Semana {schedule.days[0]?.short_date} a {schedule.days[5]?.short_date} ·{' '}
              {schedule.cycle_step_label}
            </div>
          </div>
          <div className="text-right text-[10px] text-slate-500 font-mono tabular-nums">
            Impresso em {new Date().toLocaleDateString('pt-BR')}
          </div>
        </div>
      </div>

      {/* Top Toolbar: Week Navigation + Search + Clear + Print */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => shiftWeek(-7)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Anterior
            </button>
            <div className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
              {schedule.days[0]?.short_date} — {schedule.days[5]?.short_date}
            </div>
            <button
              type="button"
              onClick={() => shiftWeek(7)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Próxima
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <input
              type="date"
              value={schedule.week_start}
              onChange={(e) => e.target.value && onChangeWeek(e.target.value)}
              aria-label="Escolher semana"
              className="px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filtrar pessoa ou setor..."
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900 w-48"
              />
            </div>

            <button
              type="button"
              onClick={onOpenClearModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpar Escala
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir Dia
            </button>
          </div>
        </div>

        {/* 6-Day Selector Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-3 border-t border-slate-100">
          {daySummaries.map((day) => {
            const isActive = day.day_index === selectedDayIndex;
            const hasIssues = !day.is_holiday && (day.criticalCount > 0 || day.missingSigners > 0);
            return (
              <button
                key={day.day_index}
                type="button"
                onClick={() => setSelectedDayIndex(day.day_index)}
                className={`text-left px-3 py-2 rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-slate-900 text-white border-slate-900'
                    : day.is_holiday
                      ? 'bg-rose-50/60 border-rose-200 text-rose-900 hover:bg-rose-50'
                      : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold">{day.label}</span>
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      isActive ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {day.short_date}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-1 text-[11px]">
                  {day.is_holiday ? (
                    <span className={isActive ? 'text-rose-300 font-medium' : 'text-rose-700 font-medium'}>
                      Feriado
                    </span>
                  ) : !day.is_scheduled ? (
                    <span className={isActive ? 'text-slate-300 font-medium' : 'text-slate-400 font-medium'}>
                      Sem escala
                    </span>
                  ) : hasIssues ? (
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        isActive ? 'text-amber-300' : 'text-rose-700'
                      }`}
                    >
                      <AlertTriangle className="w-3 h-3" />
                      {day.missingSigners > 0
                        ? `${day.missingSigners} sem assin.`
                        : `${day.criticalCount} déficit`}
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        isActive ? 'text-emerald-300' : 'text-emerald-700'
                      }`}
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      Estável
                    </span>
                  )}
                  {!day.is_holiday && day.is_scheduled && (
                    <span
                      className={`font-mono tabular-nums ${
                        isActive ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {day.workingCount} ativ.
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Instruction & Auth Strip */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>
              Arraste o cartão de qualquer pessoa para outro setor (Assistência ou Titular) ou para{' '}
              <strong className="text-slate-900">Folga do Dia</strong>. As mudanças atualizam a escala na hora.
            </span>
          </div>
          {!isAdminUnlocked && (
            <button
              type="button"
              onClick={onRequireAuth}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
              Desbloquear para Mover
            </button>
          )}
        </div>
      </div>

      {/* Holiday Closed Banner OR Unscheduled Empty State OR Drag-and-Drop Sector Columns */}
      {activeDay?.is_holiday ? (
        <div className="bg-white border border-rose-200 rounded-xl p-8 text-center space-y-2">
          <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 mx-auto flex items-center justify-center">
            <CalendarOff className="w-5 h-5" />
          </div>
          <h2 className="text-base font-bold text-slate-900">
            Serventia Fechada — {activeDay.holiday_name || 'Feriado'}
          </h2>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            {DAY_NAMES[selectedDayIndex]} ({activeDay.short_date}) está cadastrado como feriado/recesso.
            Selecione outro dia útil acima para arrastar colaboradores entre os setores.
          </p>
        </div>
      ) : !activeDay?.is_scheduled ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 mx-auto flex items-center justify-center">
            <CalendarOff className="w-5 h-5" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="text-base font-bold text-slate-900">
              Escala ainda não gerada para {DAY_NAMES[selectedDayIndex]} ({activeDay?.short_date})
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Comande a geração da semana para que os cartões das pessoas apareçam nos setores prontos para arrastar e soltar.
            </p>
          </div>
          <button
            type="button"
            disabled={generatingWeek}
            onClick={handleGenerateWeek}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            {!isAdminUnlocked && <Lock className="w-3.5 h-3.5" />}
            <Play className="w-3.5 h-3.5" />
            {generatingWeek ? 'Gerando Semana...' : 'Gerar Escala da Semana (Ciclo)'}
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4 items-start">
            {/* One Column per Sector */}
            {sectors.map((sector) => {
              const cards = assignmentsBySector.get(sector.id) || [];
              const inOtherSectorCards = inOtherSectorByPrimary.get(sector.id) || [];
              const offInSectorCards = dayOffByPrimarySector.get(sector.id) || [];
              const metric = dayMetricsBySector.get(sector.id);
              const isDropActive = dragOverTarget === `sector-${sector.id}`;
              const hasDeficit = metric ? metric.deficit > 0 : false;
              const missingSigner = metric ? metric.missing_signer : false;

              return (
                <div
                  key={sector.id}
                  onDragOver={(e) => handleDragOverColumn(e, `sector-${sector.id}`)}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverTarget(null);
                    }
                  }}
                  onDrop={(e) => handleDropOnSector(e, sector.id)}
                  className={`rounded-xl border transition-all flex flex-col min-h-[240px] ${
                    isDropActive
                      ? 'border-slate-900 ring-2 ring-slate-900/20 bg-slate-50'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  {/* Sector Column Header */}
                  <div className="px-3.5 py-3 border-b border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: sector.color_hex }}
                        />
                        <h3 className="text-xs font-bold text-slate-900 truncate">
                          {sector.name}
                        </h3>
                      </div>
                      <span
                        className={`text-xs font-mono tabular-nums font-bold shrink-0 ${
                          hasDeficit ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {metric ? `${metric.effective_present}/${metric.min_required}` : cards.length}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-mono">
                        {sector.code} · {offInSectorCards.length} folga · {inOtherSectorCards.length} outro set.
                      </span>
                      <div className="flex items-center gap-2">
                        {sector.requires_signer && (
                          <span
                            className={`font-semibold ${
                              missingSigner ? 'text-rose-700' : 'text-slate-600'
                            }`}
                          >
                            {missingSigner
                              ? 'Sem Assinante'
                              : `Assin.: ${metric?.signers_present ?? 0}`}
                          </span>
                        )}
                        {hasDeficit && (
                          <span className="font-semibold text-rose-700">
                            Déficit -{metric?.deficit}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Working Cards List */}
                  <div className="p-2.5 space-y-2 flex-1">
                    {cards.length === 0 ? (
                      <div className="h-20 border border-dashed border-slate-200 rounded-lg flex items-center justify-center text-[11px] text-slate-400 text-center px-3">
                        Solte uma pessoa aqui para alocar em {sector.name}
                      </div>
                    ) : (
                      cards.map((assignment) => renderEmployeeCard(assignment, false))
                    )}

                    {/* Titulares of this sector working in ANOTHER sector today */}
                    {inOtherSectorCards.length > 0 && (
                      <div className="pt-2.5 mt-2 border-t border-dashed border-indigo-200 space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] font-bold text-indigo-800 px-0.5">
                          <span>Em outro setor neste dia</span>
                          <span className="font-mono tabular-nums">{inOtherSectorCards.length}</span>
                        </div>
                        {inOtherSectorCards.map((a) => {
                          const destSec = sectorMap.get(a.assigned_sector_id);
                          const isBusy = busyEmployeeId === a.employee_id;
                          return (
                            <div
                              key={`other_${a.employee_id}`}
                              draggable={!isBusy}
                              onDragStart={(e) => handleDragStart(e, a.employee_id)}
                              onDragEnd={handleDragEnd}
                              className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 flex items-center justify-between gap-2 text-xs cursor-grab"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-indigo-950 truncate">
                                  {a.employee_name}
                                </div>
                                <div className="text-[10px] text-indigo-800 font-medium truncate">
                                  Atuando em {destSec?.name || destSec?.code} ({destSec?.code})
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  executeMove(a.employee_id, { type: 'SECTOR', sectorId: sector.id })
                                }
                                className="px-2 py-1 text-[10px] font-semibold text-indigo-900 bg-white hover:bg-indigo-100 border border-indigo-200 rounded shrink-0 no-print"
                              >
                                Trazer
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Titulares of this sector ON FOLGA today */}
                    {offInSectorCards.length > 0 && (
                      <div className="pt-2.5 mt-2 border-t border-dashed border-slate-200 space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] font-bold text-slate-600 px-0.5">
                          <span className="inline-flex items-center gap-1">
                            <Sun className="w-3 h-3 text-amber-600" />
                            De folga no dia (deste setor)
                          </span>
                          <span className="font-mono tabular-nums">{offInSectorCards.length}</span>
                        </div>
                        {offInSectorCards.map((a) => {
                          const isBusy = busyEmployeeId === a.employee_id;
                          return (
                            <div
                              key={`off_${a.employee_id}`}
                              draggable={!isBusy}
                              onDragStart={(e) => handleDragStart(e, a.employee_id)}
                              onDragEnd={handleDragEnd}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs cursor-grab"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-800 truncate">
                                  {a.employee_name}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {a.is_override ? 'Folga ajustada *' : 'Folga do ciclo'}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  executeMove(a.employee_id, { type: 'SECTOR', sectorId: sector.id })
                                }
                                className="px-2 py-1 text-[10px] font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded shrink-0 no-print"
                              >
                                Escalar
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Folga do Dia Drop Column */}
            <div
              onDragOver={(e) => handleDragOverColumn(e, 'FOLGA')}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragOverTarget(null);
                }
              }}
              onDrop={handleDropOnFolga}
              className={`rounded-xl border transition-all flex flex-col min-h-[240px] ${
                dragOverTarget === 'FOLGA'
                  ? 'border-slate-900 ring-2 ring-slate-900/20 bg-slate-100'
                  : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              <div className="px-3.5 py-3 border-b border-slate-200 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sun className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                    <h3 className="text-xs font-bold text-slate-900">Folga do Dia</h3>
                  </div>
                  <span className="text-xs font-mono tabular-nums font-bold text-slate-700">
                    {dayOffAssignments.length}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500">
                  Arraste para cá para dar folga, ou daqui para um setor para escalar
                </div>
              </div>

              <div className="p-2.5 space-y-2 flex-1">
                {dayOffAssignments.length === 0 ? (
                  <div className="h-24 border border-dashed border-slate-300 rounded-lg flex items-center justify-center text-[11px] text-slate-400 text-center px-3">
                    Nenhuma pessoa de folga em {DAY_NAMES[selectedDayIndex]}
                  </div>
                ) : (
                  dayOffAssignments.map((assignment) => renderEmployeeCard(assignment, true))
                )}
              </div>
            </div>
          </div>

          {/* Read-only Vacation Strip */}
          {vacationAssignments.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <h3 className="text-xs font-bold text-slate-900">
                  Em Férias / Afastados em {DAY_NAMES[selectedDayIndex]} ({activeDay?.short_date})
                </h3>
                <span className="text-[11px] text-slate-500">
                  Bloqueados automaticamente (respeitando o cadastro de férias)
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                {vacationAssignments.map((v) => {
                  const prim = sectorMap.get(v.primary_sector_id);
                  return (
                    <div
                      key={v.employee_id}
                      className="px-3 py-2 rounded-lg border border-sky-200 bg-sky-50/60 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-sky-950 truncate">
                          {v.employee_name}
                        </div>
                        <div className="text-[11px] text-sky-700 truncate">
                          {prim?.name || 'Setor'} · {v.note || 'Férias'}
                        </div>
                      </div>
                      <span className="text-[10px] font-bold text-sky-800 shrink-0">FÉRIAS</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
