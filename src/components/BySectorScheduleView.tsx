import React, { useState, useMemo, useEffect } from 'react';
import {
  Sector,
  Employee,
  WeekScheduleResponse,
  DailyAssignment,
  DayIndex,
  DAY_NAMES,
  DAY_SHORT_NAMES,
} from '../types';
import {
  ChevronLeft,
  ChevronRight,
  GripVertical,
  RotateCcw,
  Sun,
  UserPlus,
  AlertTriangle,
  CheckCircle2,
  Lock,
  CalendarOff,
  Play,
  Printer,
  Trash2,
} from 'lucide-react';

interface BySectorScheduleViewProps {
  cartorioName: string;
  sectors: Sector[];
  employees: Employee[];
  schedule: WeekScheduleResponse;
  isAdminUnlocked: boolean;
  adminPassword: string;
  initialSectorId?: number;
  onChangeWeek: (newWeekStart: string) => void;
  onRequireAuth: () => void;
  onRefresh: () => void;
  onNotify: (text: string, type?: 'info' | 'error') => void;
  onOpenClearModal: () => void;
  onOpenDayView?: (dayIndex: DayIndex) => void;
}

interface SectorDragPayload {
  employeeId: number;
  dayIndex: DayIndex;
}

export const BySectorScheduleView: React.FC<BySectorScheduleViewProps> = ({
  cartorioName,
  sectors,
  employees,
  schedule,
  isAdminUnlocked,
  adminPassword,
  initialSectorId,
  onChangeWeek,
  onRequireAuth,
  onRefresh,
  onNotify,
  onOpenClearModal,
  onOpenDayView,
}) => {
  const [selectedSectorId, setSelectedSectorId] = useState<number>(
    initialSectorId && sectors.some((s) => s.id === initialSectorId)
      ? initialSectorId
      : sectors[0]?.id || 1
  );
  const [dragPayload, setDragPayload] = useState<SectorDragPayload | null>(null);
  const [dragOverZone, setDragOverZone] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [generatingWeek, setGeneratingWeek] = useState<boolean>(false);

  useEffect(() => {
    if (initialSectorId && sectors.some((s) => s.id === initialSectorId)) {
      setSelectedSectorId(initialSectorId);
    } else if (sectors.length > 0 && !sectors.some((s) => s.id === selectedSectorId)) {
      setSelectedSectorId(sectors[0].id);
    }
  }, [initialSectorId, sectors, selectedSectorId]);

  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s])), [sectors]);
  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const activeSector = useMemo(
    () => sectorMap.get(selectedSectorId) || sectors[0],
    [sectorMap, selectedSectorId, sectors]
  );

  const shiftWeek = (deltaWeeks: number) => {
    const [y, m, d] = schedule.week_start.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaWeeks * 7, 12, 0, 0));
    const ny = dt.getUTCFullYear();
    const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const nd = String(dt.getUTCDate()).padStart(2, '0');
    onChangeWeek(`${ny}-${nm}-${nd}`);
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
      if (!res.ok) throw new Error(data.error || 'Erro ao gerar escala da semana.');
      onNotify(data.message || 'Escala da semana gerada com sucesso.', 'info');
      onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Erro ao gerar escala.', 'error');
    } finally {
      setGeneratingWeek(false);
    }
  };

  // Summary per sector across the 6 days for the top selector cards
  const sectorHealthSummaries = useMemo(() => {
    return sectors.map((sec) => {
      const metrics = schedule.sector_metrics.filter((m) => m.sector_id === sec.id && !m.is_holiday);
      const criticalDays = metrics.filter((m) => m.status === 'CRITICO').length;
      const missingSignerDays = metrics.filter((m) => m.missing_signer).length;
      const titularCount = employees.filter((e) => e.active && e.primary_sector_id === sec.id).length;
      return {
        sector: sec,
        criticalDays,
        missingSignerDays,
        titularCount,
      };
    });
  }, [sectors, schedule.sector_metrics, employees]);

  const executeAllocation = async (
    dayIndex: DayIndex,
    employeeId: number,
    target: { type: 'SECTOR'; sectorId: number } | { type: 'FOLGA' }
  ) => {
    const dayObj = schedule.days.find((d) => d.day_index === dayIndex);
    if (dayObj?.is_holiday) {
      onNotify(`Serventia fechada em ${DAY_SHORT_NAMES[dayIndex]} (${dayObj.holiday_name}).`, 'error');
      return;
    }

    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }

    const emp = employeeMap.get(employeeId);
    if (!emp) return;

    const currentAssign = schedule.assignments.find(
      (a) => a.employee_id === employeeId && a.day_index === dayIndex
    );
    if (currentAssign?.status === 'FERIAS') {
      onNotify(`${emp.name} está de férias em ${DAY_SHORT_NAMES[dayIndex]}.`, 'error');
      return;
    }

    const opKey = `${employeeId}_${dayIndex}`;
    setBusyKey(opKey);
    try {
      let nextStatus: 'TRABALHANDO' | 'ASSISTENCIA' | 'FOLGA_TROCADA' = 'TRABALHANDO';
      let nextSectorId = emp.primary_sector_id;
      let nextNote = '';
      let msg = '';

      if (target.type === 'FOLGA') {
        nextStatus = 'FOLGA_TROCADA';
        nextSectorId = emp.primary_sector_id;
        nextNote = `Folga definida na visão Por Setor (${activeSector?.code || ''})`;
        msg = `${emp.name} colocado(a) de Folga em ${DAY_SHORT_NAMES[dayIndex]}.`;
      } else {
        const destSector = sectorMap.get(target.sectorId);
        const isPrimary = target.sectorId === emp.primary_sector_id;
        nextStatus = isPrimary ? 'TRABALHANDO' : 'ASSISTENCIA';
        nextSectorId = target.sectorId;
        const prioIdx = (emp.secondary_sector_ids || []).indexOf(target.sectorId);
        nextNote = isPrimary
          ? 'Retornou ao setor titular'
          : prioIdx >= 0
            ? `Assistência (${prioIdx + 1}ª ajuda) em ${destSector?.code || ''}`
            : `Assistência em ${destSector?.code || ''}`;
        msg = isPrimary
          ? `${emp.name} alocado(a) como titular em ${destSector?.name || ''} (${DAY_SHORT_NAMES[dayIndex]}).`
          : `${emp.name} alocado(a) para ajudar em ${destSector?.name || ''} (${DAY_SHORT_NAMES[dayIndex]}).`;
      }

      const res = await fetch('/api/schedule/override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: schedule.week_start,
          day_index: dayIndex,
          employee_id: employeeId,
          status: nextStatus,
          assigned_sector_id: nextSectorId,
          note: nextNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao atualizar escala do setor.');
      onNotify(msg, 'info');
      onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Erro ao salvar alteração.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleResetCell = async (dayIndex: DayIndex, employeeId: number, employeeName: string) => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    const opKey = `${employeeId}_${dayIndex}`;
    setBusyKey(opKey);
    try {
      const res = await fetch('/api/schedule/clear-override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: schedule.week_start,
          day_index: dayIndex,
          employee_id: employeeId,
        }),
      });
      if (!res.ok) throw new Error('Erro ao restaurar ciclo.');
      onNotify(`${employeeName} (${DAY_SHORT_NAMES[dayIndex]}) voltou ao ciclo automático.`, 'info');
      onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Erro ao restaurar ciclo.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  if (!activeSector) return null;

  return (
    <div className="space-y-4">
      {/* Print Header */}
      <div className="print-only border-b-2 border-slate-900 pb-3 mb-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold text-slate-600">{cartorioName}</div>
            <h1 className="text-lg font-bold text-slate-900">
              Escala Semanal por Setor — {activeSector.name} ({activeSector.code})
            </h1>
            <div className="text-xs text-slate-600 mt-0.5">
              Semana {schedule.days[0]?.short_date} a {schedule.days[5]?.short_date} · Mínimo diário:{' '}
              {activeSector.min_daily_staff}
            </div>
          </div>
          <div className="text-right text-[10px] text-slate-500 font-mono tabular-nums">
            Impresso em {new Date().toLocaleDateString('pt-BR')}
          </div>
        </div>
      </div>

      {/* Top Controls & Sector Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => shiftWeek(-1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Anterior
            </button>
            <div className="px-3.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
              {schedule.days[0]?.short_date} — {schedule.days[5]?.short_date}
            </div>
            <button
              type="button"
              onClick={() => shiftWeek(1)}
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
              Imprimir Setor
            </button>
          </div>
        </div>

        {/* Sector Tabs Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-3 border-t border-slate-100">
          {sectorHealthSummaries.map(({ sector, criticalDays, missingSignerDays, titularCount }) => {
            const isSelected = sector.id === activeSector.id;
            const hasAlert = schedule.is_scheduled && (criticalDays > 0 || missingSignerDays > 0);
            return (
              <button
                key={sector.id}
                type="button"
                onClick={() => setSelectedSectorId(sector.id)}
                className={`text-left p-3 rounded-lg border transition-all ${
                  isSelected
                    ? 'bg-slate-900 text-white border-slate-900'
                    : hasAlert
                      ? 'bg-rose-50/50 border-rose-200 text-slate-900 hover:bg-rose-50'
                      : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: sector.color_hex }}
                    />
                    <span className="text-xs font-bold truncate">{sector.name}</span>
                  </div>
                  <span
                    className={`text-[10px] font-mono tabular-nums shrink-0 ${
                      isSelected ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {sector.code}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px] font-mono tabular-nums">
                  <span className={isSelected ? 'text-slate-300' : 'text-slate-600'}>
                    {titularCount} tit · Mín {sector.min_daily_staff}
                  </span>
                  {schedule.is_scheduled && (
                    <span
                      className={`font-sans font-semibold ${
                        hasAlert
                          ? isSelected
                            ? 'text-amber-300'
                            : 'text-rose-700'
                          : isSelected
                            ? 'text-emerald-300'
                            : 'text-emerald-700'
                      }`}
                    >
                      {hasAlert
                        ? `${criticalDays + missingSignerDays} alerta(s)`
                        : 'OK'}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty state if week not scheduled */}
      {!schedule.is_scheduled ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 mx-auto flex items-center justify-center">
            <CalendarOff className="w-5 h-5" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="text-base font-bold text-slate-900">
              Escala ainda não gerada para {activeSector.name} nesta semana
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Comande a geração da escala semanal para ver quem trabalha em {activeSector.name}, quem está de folga e puxar reforços de outros setores.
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
        /* 6-Day Columns for the Selected Sector */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 gap-3.5 items-start">
          {schedule.days.map((day) => {
            const metric = schedule.sector_metrics.find(
              (m) => m.sector_id === activeSector.id && m.day_index === day.day_index
            );
            const dayAssignments = schedule.assignments.filter((a) => a.day_index === day.day_index);

            // 1. Working in this sector today (Titulares + Assistências)
            const workingHere = dayAssignments
              .filter(
                (a) =>
                  (a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA') &&
                  a.assigned_sector_id === activeSector.id
              )
              .sort((a, b) =>
                a.employee_name.localeCompare(b.employee_name, 'pt-BR', { sensitivity: 'base' })
              );

            // 2. Titulares of this sector who are working in ANOTHER sector today
            const titularsInOtherSector = dayAssignments
              .filter(
                (a) =>
                  a.primary_sector_id === activeSector.id &&
                  (a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA') &&
                  a.assigned_sector_id !== activeSector.id
              )
              .sort((a, b) =>
                a.employee_name.localeCompare(b.employee_name, 'pt-BR', { sensitivity: 'base' })
              );

            // 3. Titulares of this sector who are on FOLGA or VACATION today
            const titularsOnOffOrVac = dayAssignments
              .filter(
                (a) =>
                  a.primary_sector_id === activeSector.id &&
                  (a.status === 'FOLGA_CICLO' ||
                    a.status === 'FOLGA_TROCADA' ||
                    a.status === 'FERIAS')
              )
              .sort((a, b) =>
                a.employee_name.localeCompare(b.employee_name, 'pt-BR', { sensitivity: 'base' })
              );

            // 3. Available helpers working in OTHER sectors today, sorted by priority (1st, 2nd, 3rd help for this sector)
            const availableHelpers = dayAssignments
              .filter((a) => {
                if (a.status !== 'TRABALHANDO' && a.status !== 'ASSISTENCIA') return false;
                if (a.assigned_sector_id === activeSector.id) return false;
                return true;
              })
              .map((a) => {
                const emp = employeeMap.get(a.employee_id);
                const prioIdx = emp ? (emp.secondary_sector_ids || []).indexOf(activeSector.id) : -1;
                return { assignment: a, emp, prioIdx };
              })
              .sort((x, y) => {
                const rankX = x.prioIdx === -1 ? 99 : x.prioIdx;
                const rankY = y.prioIdx === -1 ? 99 : y.prioIdx;
                if (rankX !== rankY) return rankX - rankY;
                return x.assignment.employee_name.localeCompare(
                  y.assignment.employee_name,
                  'pt-BR',
                  { sensitivity: 'base' }
                );
              });

            const workDropKey = `work_${day.day_index}`;
            const folgaDropKey = `folga_${day.day_index}`;
            const hasDeficit = metric ? metric.deficit > 0 : false;
            const missingSigner = metric ? metric.missing_signer : false;

            return (
              <div
                key={day.day_index}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
              >
                {/* Day Header */}
                <div
                  className={`px-3.5 py-3 border-b border-slate-200 ${
                    day.is_holiday
                      ? 'bg-sky-50'
                      : hasDeficit || missingSigner
                        ? 'bg-rose-50/60'
                        : 'bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => onOpenDayView?.(day.day_index)}
                      title="Abrir todos os setores deste dia (Por Dia)"
                      className="text-xs font-bold text-slate-900 hover:underline"
                    >
                      {DAY_NAMES[day.day_index]}
                    </button>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">
                      {day.short_date}
                    </span>
                  </div>

                  {day.is_holiday ? (
                    <div className="mt-1 text-[11px] font-bold text-sky-800 truncate">
                      FECHADO · {day.holiday_name}
                    </div>
                  ) : (
                    <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px] font-mono tabular-nums">
                      <span
                        className={`inline-flex items-center gap-1 font-bold ${
                          hasDeficit || missingSigner ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {hasDeficit || missingSigner ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : (
                          <CheckCircle2 className="w-3 h-3" />
                        )}
                        {metric?.effective_present ?? workingHere.length}/{activeSector.min_daily_staff} pres.
                      </span>
                      {activeSector.requires_signer && (
                        <span
                          className={
                            missingSigner ? 'text-rose-700 font-bold' : 'text-slate-600'
                          }
                        >
                          {missingSigner ? 'Sem Assin.' : `Assin.: ${metric?.signers_present ?? 0}`}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {day.is_holiday ? (
                  <div className="p-6 text-center text-xs text-sky-800">
                    Feriado / Recesso ({day.holiday_name})
                  </div>
                ) : (
                  <div className="p-3 space-y-3 flex-1 flex flex-col">
                    {/* Drop Zone 1: Working in this sector */}
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverZone !== workDropKey) setDragOverZone(workDropKey);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                          setDragOverZone(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverZone(null);
                        if (dragPayload && dragPayload.dayIndex === day.day_index) {
                          executeAllocation(day.day_index, dragPayload.employeeId, {
                            type: 'SECTOR',
                            sectorId: activeSector.id,
                          });
                        }
                        setDragPayload(null);
                      }}
                      className={`rounded-lg border p-2 transition-colors ${
                        dragOverZone === workDropKey
                          ? 'border-slate-900 bg-slate-100 ring-2 ring-slate-900/20'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-800 mb-2 px-0.5">
                        <span>Trabalhando no Setor</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {workingHere.length}
                        </span>
                      </div>

                      <div className="space-y-1.5 min-h-[52px]">
                        {workingHere.length === 0 ? (
                          <div className="h-12 rounded border border-dashed border-slate-200 flex items-center justify-center text-[11px] text-slate-400 text-center px-2">
                            Ninguém escalado · Arraste ou puxe abaixo
                          </div>
                        ) : (
                          workingHere.map((assign) => {
                            const isBusy = busyKey === `${assign.employee_id}_${day.day_index}`;
                            const origSec = sectorMap.get(assign.primary_sector_id);
                            return (
                              <div
                                key={assign.employee_id}
                                draggable={!isBusy}
                                onDragStart={() =>
                                  setDragPayload({
                                    employeeId: assign.employee_id,
                                    dayIndex: day.day_index,
                                  })
                                }
                                onDragEnd={() => {
                                  setDragPayload(null);
                                  setDragOverZone(null);
                                }}
                                className={`p-2 rounded-md border text-xs transition-all select-none ${
                                  assign.is_assistance
                                    ? 'bg-amber-50/70 border-amber-300 text-amber-950'
                                    : 'bg-slate-50/80 border-slate-200 text-slate-900'
                                } ${isBusy ? 'opacity-50 pointer-events-none' : 'cursor-grab active:cursor-grabbing'}`}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <div className="flex items-center gap-1 min-w-0">
                                    <GripVertical className="w-3 h-3 text-slate-400 shrink-0 no-print" />
                                    <span className="font-semibold truncate">{assign.employee_name}</span>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {assign.can_sign && (
                                      <span className="text-[10px] font-bold text-emerald-700">Assina</span>
                                    )}
                                    {assign.is_override && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleResetCell(
                                            day.day_index,
                                            assign.employee_id,
                                            assign.employee_name
                                          )
                                        }
                                        title="Voltar ao ciclo automático"
                                        className="p-0.5 text-amber-700 hover:text-amber-950 no-print"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                </div>

                                <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-slate-500">
                                  <span>
                                    {assign.is_assistance
                                      ? `Reforço de ${origSec?.code || ''}`
                                      : 'Titular do setor'}
                                  </span>
                                  <select
                                    aria-label={`Mover ${assign.employee_name}`}
                                    value={String(assign.assigned_sector_id)}
                                    disabled={isBusy}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      if (val === 'FOLGA') {
                                        executeAllocation(day.day_index, assign.employee_id, {
                                          type: 'FOLGA',
                                        });
                                      } else {
                                        executeAllocation(day.day_index, assign.employee_id, {
                                          type: 'SECTOR',
                                          sectorId: Number(val),
                                        });
                                      }
                                    }}
                                    className="px-1.5 py-0.5 text-[10px] bg-white border border-slate-200 rounded text-slate-700 focus:outline-none no-print"
                                  >
                                    {sectors.map((s) => (
                                      <option key={s.id} value={String(s.id)}>
                                        {s.code}
                                      </option>
                                    ))}
                                    <option value="FOLGA">Folga</option>
                                  </select>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* Section 2: Titulares of this sector working in ANOTHER sector today */}
                    {titularsInOtherSector.length > 0 && (
                      <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-2">
                        <div className="flex items-center justify-between text-[11px] font-bold text-indigo-900 mb-1.5 px-0.5">
                          <span>Em Outro Setor Hoje</span>
                          <span className="font-mono tabular-nums text-indigo-700">
                            {titularsInOtherSector.length}
                          </span>
                        </div>
                        <div className="space-y-1">
                          {titularsInOtherSector.map((assign) => {
                            const isBusy = busyKey === `${assign.employee_id}_${day.day_index}`;
                            const otherSec = sectorMap.get(assign.assigned_sector_id);
                            return (
                              <div
                                key={assign.employee_id}
                                draggable={!isBusy}
                                onDragStart={() =>
                                  setDragPayload({
                                    employeeId: assign.employee_id,
                                    dayIndex: day.day_index,
                                  })
                                }
                                onDragEnd={() => {
                                  setDragPayload(null);
                                  setDragOverZone(null);
                                }}
                                className="px-2 py-1.5 rounded border border-indigo-200 bg-white text-[11px] flex items-center justify-between gap-1 cursor-grab"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-indigo-950 truncate">
                                    {assign.employee_name}
                                  </div>
                                  <div className="text-[10px] text-indigo-800 font-medium truncate">
                                    Em {otherSec?.name || otherSec?.code} ({otherSec?.code})
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    executeAllocation(day.day_index, assign.employee_id, {
                                      type: 'SECTOR',
                                      sectorId: activeSector.id,
                                    })
                                  }
                                  className="px-2 py-0.5 text-[10px] font-semibold text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded shrink-0 no-print"
                                >
                                  Trazer
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Drop Zone 3: Titulares on Folga / Vacation Today */}
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverZone !== folgaDropKey) setDragOverZone(folgaDropKey);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                          setDragOverZone(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverZone(null);
                        if (dragPayload && dragPayload.dayIndex === day.day_index) {
                          executeAllocation(day.day_index, dragPayload.employeeId, {
                            type: 'FOLGA',
                          });
                        }
                        setDragPayload(null);
                      }}
                      className={`rounded-lg border p-2 transition-colors ${
                        dragOverZone === folgaDropKey
                          ? 'border-slate-900 bg-slate-200/70 ring-2 ring-slate-900/20'
                          : 'border-slate-200 bg-slate-50/70'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1.5 px-0.5">
                        <span className="inline-flex items-center gap-1">
                          <Sun className="w-3 h-3 text-amber-600" />
                          De Folga no Dia
                        </span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {titularsOnOffOrVac.length}
                        </span>
                      </div>

                      {titularsOnOffOrVac.length === 0 ? (
                        <div className="text-[10px] text-slate-400 py-2 text-center">
                          Ninguém de folga hoje (solte aqui para dar folga)
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {titularsOnOffOrVac.map((assign) => {
                            const isBusy = busyKey === `${assign.employee_id}_${day.day_index}`;
                            const isVac = assign.status === 'FERIAS';
                            return (
                              <div
                                key={assign.employee_id}
                                draggable={!isBusy && !isVac}
                                onDragStart={() =>
                                  setDragPayload({
                                    employeeId: assign.employee_id,
                                    dayIndex: day.day_index,
                                  })
                                }
                                onDragEnd={() => {
                                  setDragPayload(null);
                                  setDragOverZone(null);
                                }}
                                className={`px-2 py-1.5 rounded border text-[11px] flex items-center justify-between gap-1 ${
                                  isVac
                                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                                    : 'bg-white border-slate-200 text-slate-700'
                                } ${!isVac && !isBusy ? 'cursor-grab active:cursor-grabbing' : ''}`}
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold truncate">{assign.employee_name}</div>
                                  <div className="text-[10px] text-slate-500">
                                    {isVac
                                      ? 'Em Férias'
                                      : assign.is_override
                                        ? 'Folga manual *'
                                        : 'Folga do ciclo'}
                                  </div>
                                </div>
                                {!isVac && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      executeAllocation(day.day_index, assign.employee_id, {
                                        type: 'SECTOR',
                                        sectorId: activeSector.id,
                                      })
                                    }
                                    className="px-2 py-0.5 text-[10px] font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded shrink-0 no-print"
                                  >
                                    Escalar
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Section 3: Pull Reinforcements from Priority Queue (1st / 2nd / 3rd Help) */}
                    <div className="pt-2 border-t border-slate-100 no-print">
                      <div className="text-[10px] font-bold text-slate-600 mb-1.5 flex items-center justify-between">
                        <span>Puxar Reforço (Por Prioridade)</span>
                        <span className="font-mono tabular-nums text-slate-400">
                          {availableHelpers.filter((h) => h.prioIdx >= 0).length} hab.
                        </span>
                      </div>
                      <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                        {availableHelpers.slice(0, 8).map(({ assignment, prioIdx }) => {
                          const curSec = sectorMap.get(assignment.assigned_sector_id);
                          const isBusy = busyKey === `${assignment.employee_id}_${day.day_index}`;
                          return (
                            <div
                              key={assignment.employee_id}
                              draggable={!isBusy}
                              onDragStart={() =>
                                setDragPayload({
                                  employeeId: assignment.employee_id,
                                  dayIndex: day.day_index,
                                })
                              }
                              onDragEnd={() => {
                                setDragPayload(null);
                                setDragOverZone(null);
                              }}
                              className="px-2 py-1 rounded border border-slate-200 bg-slate-50/60 hover:bg-slate-100 flex items-center justify-between gap-1 text-[11px] cursor-grab"
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-slate-800 truncate">
                                  {assignment.employee_name}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {prioIdx >= 0 ? (
                                    <span className="font-semibold text-indigo-700">
                                      {prioIdx + 1}ª Ajuda
                                    </span>
                                  ) : (
                                    <span>Outro setor</span>
                                  )}
                                  {' · '}Em {curSec?.code}
                                  {assignment.can_sign ? ' · Assina' : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  executeAllocation(day.day_index, assignment.employee_id, {
                                    type: 'SECTOR',
                                    sectorId: activeSector.id,
                                  })
                                }
                                title={`Puxar ${assignment.employee_name} para ajudar em ${activeSector.name}`}
                                className="inline-flex items-center gap-0.5 px-2 py-0.5 text-[10px] font-semibold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded shrink-0"
                              >
                                <UserPlus className="w-2.5 h-2.5" />
                                Puxar
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
