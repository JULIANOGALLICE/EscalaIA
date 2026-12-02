import React, { useState, useMemo } from 'react';
import {
  Sector,
  Employee,
  WeekScheduleResponse,
  DailyAssignment,
  DayIndex,
  DAY_SHORT_NAMES,
} from '../types';
import {
  GripVertical,
  RotateCcw,
  Sun,
  AlertTriangle,
  CheckCircle2,
  ArrowRightLeft,
  Lock,
  ArrowUpRight,
  CornerDownLeft,
} from 'lucide-react';

interface WeeklySectorMatrixDragBoardProps {
  sectors: Sector[];
  employees: Employee[];
  schedule: WeekScheduleResponse;
  isAdminUnlocked: boolean;
  adminPassword: string;
  searchTerm: string;
  filterSectorId: number | 'ALL';
  onRequireAuth: () => void;
  onRefresh: () => void;
  onNotify: (text: string, type?: 'info' | 'error') => void;
  onSelectDayDetail?: (dayIndex: DayIndex) => void;
}

interface DragPayload {
  employeeId: number;
  sourceDayIndex: DayIndex;
  sourceType: 'SECTOR' | 'FOLGA' | 'OTHER_SECTOR';
  sourceSectorId: number | null;
}

export const WeeklySectorMatrixDragBoard: React.FC<WeeklySectorMatrixDragBoardProps> = ({
  sectors,
  employees,
  schedule,
  isAdminUnlocked,
  adminPassword,
  searchTerm,
  filterSectorId,
  onRequireAuth,
  onRefresh,
  onNotify,
  onSelectDayDetail,
}) => {
  const [dragPayload, setDragPayload] = useState<DragPayload | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s])), [sectors]);
  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const visibleSectors = useMemo(() => {
    if (filterSectorId === 'ALL') return sectors;
    return sectors.filter((s) => s.id === filterSectorId);
  }, [sectors, filterSectorId]);

  const normalizedQuery = searchTerm.trim().toLowerCase();

  const matchesSearch = (assign: DailyAssignment) => {
    if (!normalizedQuery) return true;
    const secName = sectorMap.get(assign.assigned_sector_id)?.name.toLowerCase() || '';
    const primName = sectorMap.get(assign.primary_sector_id)?.name.toLowerCase() || '';
    return (
      assign.employee_name.toLowerCase().includes(normalizedQuery) ||
      assign.employee_role.toLowerCase().includes(normalizedQuery) ||
      secName.includes(normalizedQuery) ||
      primName.includes(normalizedQuery)
    );
  };

  // 1. Index people WORKING in `${assigned_sector_id}_${dayIndex}` (Titulares + Assistências vindas de outro setor)
  const workingBySectorDay = useMemo(() => {
    const map = new Map<string, DailyAssignment[]>();
    for (const a of schedule.assignments) {
      if (a.status !== 'TRABALHANDO' && a.status !== 'ASSISTENCIA') continue;
      if (!matchesSearch(a)) continue;
      const key = `${a.assigned_sector_id}_${a.day_index}`;
      const list = map.get(key) || [];
      list.push(a);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => {
        // Put titulares first, then assistances, alphabetical within each
        if (a.is_assistance !== b.is_assistance) return a.is_assistance ? 1 : -1;
        return a.employee_name.localeCompare(b.employee_name, 'pt-BR', { sensitivity: 'base' });
      });
    }
    return map;
  }, [schedule.assignments, normalizedQuery, sectorMap]);

  // 2. Index TITULARES of a sector who are working in ANOTHER sector on that day: `${primary_sector_id}_${dayIndex}`
  const inOtherSectorByPrimaryDay = useMemo(() => {
    const map = new Map<string, DailyAssignment[]>();
    for (const a of schedule.assignments) {
      if (a.status !== 'TRABALHANDO' && a.status !== 'ASSISTENCIA') continue;
      if (a.assigned_sector_id === a.primary_sector_id) continue;
      if (!matchesSearch(a)) continue;
      const key = `${a.primary_sector_id}_${a.day_index}`;
      const list = map.get(key) || [];
      list.push(a);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        a.employee_name.localeCompare(b.employee_name, 'pt-BR', { sensitivity: 'base' })
      );
    }
    return map;
  }, [schedule.assignments, normalizedQuery, sectorMap]);

  // 3. Index TITULARES of a sector who are ON FOLGA on that day: `${primary_sector_id}_${dayIndex}`
  const dayOffByPrimarySectorDay = useMemo(() => {
    const map = new Map<string, DailyAssignment[]>();
    for (const a of schedule.assignments) {
      if (a.status !== 'FOLGA_CICLO' && a.status !== 'FOLGA_TROCADA') continue;
      if (!matchesSearch(a)) continue;
      const key = `${a.primary_sector_id}_${a.day_index}`;
      const list = map.get(key) || [];
      list.push(a);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        a.employee_name.localeCompare(b.employee_name, 'pt-BR', { sensitivity: 'base' })
      );
    }
    return map;
  }, [schedule.assignments, normalizedQuery, sectorMap]);

  // 4. Index TITULARES of a sector who are ON VACATION on that day: `${primary_sector_id}_${dayIndex}`
  const vacationByPrimarySectorDay = useMemo(() => {
    const map = new Map<string, DailyAssignment[]>();
    for (const a of schedule.assignments) {
      if (a.status !== 'FERIAS') continue;
      if (!matchesSearch(a)) continue;
      const key = `${a.primary_sector_id}_${a.day_index}`;
      const list = map.get(key) || [];
      list.push(a);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        a.employee_name.localeCompare(b.employee_name, 'pt-BR', { sensitivity: 'base' })
      );
    }
    return map;
  }, [schedule.assignments, normalizedQuery, sectorMap]);

  // 5. Consolidated day-off assignments by dayIndex (bottom summary row)
  const dayOffByDay = useMemo(() => {
    const map = new Map<DayIndex, DailyAssignment[]>();
    for (const d of [0, 1, 2, 3, 4, 5] as DayIndex[]) map.set(d, []);
    for (const a of schedule.assignments) {
      if (a.status !== 'FOLGA_CICLO' && a.status !== 'FOLGA_TROCADA') continue;
      if (filterSectorId !== 'ALL' && a.primary_sector_id !== filterSectorId) continue;
      if (!matchesSearch(a)) continue;
      map.get(a.day_index)!.push(a);
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        a.employee_name.localeCompare(b.employee_name, 'pt-BR', { sensitivity: 'base' })
      );
    }
    return map;
  }, [schedule.assignments, filterSectorId, normalizedQuery, sectorMap]);

  // 6. Consolidated vacation assignments by dayIndex
  const vacationByDay = useMemo(() => {
    const map = new Map<DayIndex, DailyAssignment[]>();
    for (const d of [0, 1, 2, 3, 4, 5] as DayIndex[]) map.set(d, []);
    for (const a of schedule.assignments) {
      if (a.status !== 'FERIAS') continue;
      if (filterSectorId !== 'ALL' && a.primary_sector_id !== filterSectorId) continue;
      if (!matchesSearch(a)) continue;
      map.get(a.day_index)!.push(a);
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        a.employee_name.localeCompare(b.employee_name, 'pt-BR', { sensitivity: 'base' })
      );
    }
    return map;
  }, [schedule.assignments, filterSectorId, normalizedQuery, sectorMap]);

  const hasAnyVacation = useMemo(
    () => Array.from(vacationByDay.values()).some((list) => list.length > 0),
    [vacationByDay]
  );

  const metricBySectorDay = useMemo(() => {
    const map = new Map<string, (typeof schedule.sector_metrics)[number]>();
    for (const m of schedule.sector_metrics) {
      map.set(`${m.sector_id}_${m.day_index}`, m);
    }
    return map;
  }, [schedule.sector_metrics]);

  const handleDropAction = async (
    payload: DragPayload,
    targetDayIndex: DayIndex,
    target: { type: 'SECTOR'; sectorId: number } | { type: 'FOLGA' }
  ) => {
    const targetDayObj = schedule.days.find((d) => d.day_index === targetDayIndex);
    if (targetDayObj?.is_holiday) {
      onNotify(
        `Serventia fechada em ${DAY_SHORT_NAMES[targetDayIndex]} (${targetDayObj.holiday_name}).`,
        'error'
      );
      return;
    }

    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }

    const emp = employeeMap.get(payload.employeeId);
    if (!emp) return;

    const targetDayAssign = schedule.assignments.find(
      (a) => a.employee_id === emp.id && a.day_index === targetDayIndex
    );
    if (targetDayAssign?.status === 'FERIAS') {
      onNotify(`${emp.name} está de férias em ${DAY_SHORT_NAMES[targetDayIndex]}.`, 'error');
      return;
    }

    // No-op check
    if (
      payload.sourceDayIndex === targetDayIndex &&
      ((payload.sourceType === 'FOLGA' && target.type === 'FOLGA') ||
        (payload.sourceType === 'SECTOR' &&
          target.type === 'SECTOR' &&
          payload.sourceSectorId === target.sectorId))
    ) {
      return;
    }

    const opKey = `${emp.id}_${targetDayIndex}`;
    setBusyKey(opKey);
    try {
      // Smart case: dragging a person who is on FOLGA on Day X to another Day Y -> swap their day off between X and Y
      if (payload.sourceType === 'FOLGA' && payload.sourceDayIndex !== targetDayIndex) {
        const res = await fetch('/api/schedule/quick-swap-cells', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-password': adminPassword,
          },
          body: JSON.stringify({
            week_start: schedule.week_start,
            first: { employee_id: emp.id, day_index: payload.sourceDayIndex },
            second: { employee_id: emp.id, day_index: targetDayIndex },
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao mover folga.');
        onNotify(
          `Folga de ${emp.name} movida de ${DAY_SHORT_NAMES[payload.sourceDayIndex]} para ${DAY_SHORT_NAMES[targetDayIndex]}.`,
          'info'
        );
        onRefresh();
        return;
      }

      // Standard override on targetDayIndex
      let nextStatus: 'TRABALHANDO' | 'ASSISTENCIA' | 'FOLGA_TROCADA' = 'TRABALHANDO';
      let nextSectorId = emp.primary_sector_id;
      let nextNote = '';
      let msg = '';

      if (target.type === 'FOLGA') {
        nextStatus = 'FOLGA_TROCADA';
        nextSectorId = emp.primary_sector_id;
        nextNote = 'Movido para folga no quadro semanal';
        msg = `${emp.name} colocado(a) em Folga (${DAY_SHORT_NAMES[targetDayIndex]}).`;
      } else {
        const sec = sectorMap.get(target.sectorId);
        const isPrimary = target.sectorId === emp.primary_sector_id;
        nextStatus = isPrimary ? 'TRABALHANDO' : 'ASSISTENCIA';
        nextSectorId = target.sectorId;
        if (isPrimary) {
          nextNote = 'Alocado no setor titular via quadro semanal';
          msg = `${emp.name} alocado(a) no setor titular ${sec?.name || ''} (${DAY_SHORT_NAMES[targetDayIndex]}).`;
        } else {
          const prioIdx = (emp.secondary_sector_ids || []).indexOf(target.sectorId);
          nextNote =
            prioIdx >= 0
              ? `Assistência (${prioIdx + 1}ª ajuda) via quadro semanal`
              : `Assistência em ${sec?.name || ''} via quadro semanal`;
          msg = `${emp.name} movido(a) para ${sec?.name || ''} em ${DAY_SHORT_NAMES[targetDayIndex]}.`;
        }
      }

      const res = await fetch('/api/schedule/override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: schedule.week_start,
          day_index: targetDayIndex,
          employee_id: emp.id,
          status: nextStatus,
          assigned_sector_id: nextSectorId,
          note: nextNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao mover colaborador.');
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
    setBusyKey(`${employeeId}_${dayIndex}`);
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
      if (!res.ok) throw new Error('Erro ao voltar ao ciclo.');
      onNotify(
        `${employeeName} (${DAY_SHORT_NAMES[dayIndex]}) voltou ao ciclo automático.`,
        'info'
      );
      onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Erro ao restaurar ciclo.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const onCardDragStart = (e: React.DragEvent<HTMLDivElement>, payload: DragPayload) => {
    setDragPayload(payload);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/json', JSON.stringify(payload));
  };

  const parseDropPayload = (e: React.DragEvent<HTMLTableCellElement>): DragPayload | null => {
    try {
      const raw = e.dataTransfer.getData('application/json');
      if (raw) return JSON.parse(raw) as DragPayload;
    } catch {
      // fallback to state
    }
    return dragPayload;
  };

  // Chip for someone WORKING in this sector today (Titular or Assisting from another sector)
  const renderWorkingChip = (assign: DailyAssignment) => {
    const isBusy = busyKey === `${assign.employee_id}_${assign.day_index}`;
    const priSector = sectorMap.get(assign.primary_sector_id);
    const isDraggingThis =
      dragPayload?.employeeId === assign.employee_id &&
      dragPayload?.sourceDayIndex === assign.day_index;

    return (
      <div
        key={`work_${assign.employee_id}_${assign.day_index}`}
        draggable={!isBusy}
        onDragStart={(e) =>
          onCardDragStart(e, {
            employeeId: assign.employee_id,
            sourceDayIndex: assign.day_index,
            sourceType: 'SECTOR',
            sourceSectorId: assign.assigned_sector_id,
          })
        }
        onDragEnd={() => {
          setDragPayload(null);
          setDragOverKey(null);
        }}
        title={`${assign.employee_name} (${assign.employee_role}) — Arraste para outro setor ou para Folga do Dia.`}
        className={`group flex items-center justify-between gap-1 px-2 py-1.5 rounded-md border text-[11px] transition-all select-none ${
          isDraggingThis
            ? 'opacity-40 border-slate-900'
            : assign.is_assistance
              ? 'bg-amber-50 border-amber-300 text-amber-950 hover:border-amber-500'
              : 'bg-white border-slate-200 text-slate-900 hover:border-slate-500'
        } ${isBusy ? 'opacity-50 pointer-events-none' : 'cursor-grab active:cursor-grabbing'}`}
      >
        <div className="flex items-center gap-1 min-w-0">
          <GripVertical className="w-3 h-3 text-slate-400 shrink-0 no-print" />
          <div className="min-w-0 leading-tight">
            <div className="font-semibold truncate">{assign.employee_name}</div>
            <div className="flex items-center gap-1 text-[9px] text-slate-500">
              {assign.is_assistance ? (
                <span className="text-amber-800 font-semibold">
                  Veio de {priSector?.code} ({priSector?.name})
                </span>
              ) : (
                <span>
                  {assign.can_sign ? (
                    <strong className="text-emerald-700">Titular · Assina</strong>
                  ) : (
                    'Titular'
                  )}
                </span>
              )}
              {assign.is_override && <span className="font-bold text-slate-700">*</span>}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {assign.can_sign && assign.is_assistance && (
            <span className="text-[9px] font-bold text-emerald-700" title="Escrevente que assina">
              Ass
            </span>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleDropAction(
                {
                  employeeId: assign.employee_id,
                  sourceDayIndex: assign.day_index,
                  sourceType: 'SECTOR',
                  sourceSectorId: assign.assigned_sector_id,
                },
                assign.day_index,
                { type: 'FOLGA' }
              );
            }}
            title="Colocar de folga neste dia"
            className="p-0.5 text-slate-400 hover:text-slate-800 opacity-0 group-hover:opacity-100 transition-opacity no-print"
          >
            <Sun className="w-3 h-3" />
          </button>
          {assign.is_override && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleResetCell(assign.day_index, assign.employee_id, assign.employee_name);
              }}
              title="Voltar ao ciclo automático"
              className="p-0.5 text-amber-700 hover:text-amber-950 opacity-80 group-hover:opacity-100 no-print"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    );
  };

  // Chip for a TITULAR of this sector who is working in ANOTHER sector today
  const renderInOtherSectorChip = (assign: DailyAssignment, homeSector: Sector) => {
    const isBusy = busyKey === `${assign.employee_id}_${assign.day_index}`;
    const destSector = sectorMap.get(assign.assigned_sector_id);
    const isDraggingThis =
      dragPayload?.employeeId === assign.employee_id &&
      dragPayload?.sourceDayIndex === assign.day_index;

    return (
      <div
        key={`other_${assign.employee_id}_${assign.day_index}`}
        draggable={!isBusy}
        onDragStart={(e) =>
          onCardDragStart(e, {
            employeeId: assign.employee_id,
            sourceDayIndex: assign.day_index,
            sourceType: 'OTHER_SECTOR',
            sourceSectorId: assign.assigned_sector_id,
          })
        }
        onDragEnd={() => {
          setDragPayload(null);
          setDragOverKey(null);
        }}
        title={`${assign.employee_name} é titular de ${homeSector.name}, mas está atuando em ${destSector?.name || 'outro setor'} neste dia. Clique na seta ou arraste para trazer de volta.`}
        className={`group flex items-center justify-between gap-1 px-2 py-1 rounded-md border border-indigo-200 bg-indigo-50/70 text-indigo-950 text-[11px] transition-all select-none ${
          isDraggingThis ? 'opacity-40 border-slate-900' : 'hover:border-indigo-400'
        } ${isBusy ? 'opacity-50 pointer-events-none' : 'cursor-grab active:cursor-grabbing'}`}
      >
        <div className="flex items-center gap-1 min-w-0">
          <ArrowUpRight className="w-3 h-3 text-indigo-600 shrink-0" />
          <div className="min-w-0 leading-tight">
            <div className="font-semibold truncate">{assign.employee_name}</div>
            <div className="text-[9px] text-indigo-800 font-medium truncate">
              Em {destSector?.name || destSector?.code} ({destSector?.code})
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleDropAction(
              {
                employeeId: assign.employee_id,
                sourceDayIndex: assign.day_index,
                sourceType: 'OTHER_SECTOR',
                sourceSectorId: assign.assigned_sector_id,
              },
              assign.day_index,
              { type: 'SECTOR', sectorId: homeSector.id }
            );
          }}
          title={`Trazer ${assign.employee_name} de volta para ${homeSector.name}`}
          className="p-0.5 text-indigo-700 hover:text-indigo-950 hover:bg-indigo-100 rounded shrink-0 no-print"
        >
          <CornerDownLeft className="w-3 h-3" />
        </button>
      </div>
    );
  };

  // Chip for a TITULAR of this sector (or in the consolidated Folga row) who is ON FOLGA today
  const renderFolgaChip = (assign: DailyAssignment, showSectorBadge: boolean) => {
    const isBusy = busyKey === `${assign.employee_id}_${assign.day_index}`;
    const priSector = sectorMap.get(assign.primary_sector_id);
    const isDraggingThis =
      dragPayload?.employeeId === assign.employee_id &&
      dragPayload?.sourceDayIndex === assign.day_index;

    return (
      <div
        key={`folga_${assign.employee_id}_${assign.day_index}_${showSectorBadge ? 'all' : 'sec'}`}
        draggable={!isBusy}
        onDragStart={(e) =>
          onCardDragStart(e, {
            employeeId: assign.employee_id,
            sourceDayIndex: assign.day_index,
            sourceType: 'FOLGA',
            sourceSectorId: null,
          })
        }
        onDragEnd={() => {
          setDragPayload(null);
          setDragOverKey(null);
        }}
        title={`${assign.employee_name} (${priSector?.name || ''}) está de FOLGA neste dia. Arraste para um setor para escalar no trabalho, ou arraste para outro dia da semana para mudar o dia da folga.`}
        className={`group flex items-center justify-between gap-1 px-2 py-1 rounded-md border text-[11px] transition-all select-none ${
          isDraggingThis
            ? 'opacity-40 border-slate-900'
            : showSectorBadge
              ? 'bg-white border-slate-300 text-slate-800 hover:border-slate-900'
              : 'bg-slate-100/90 border-slate-300 text-slate-700 hover:border-slate-500'
        } ${isBusy ? 'opacity-50 pointer-events-none' : 'cursor-grab active:cursor-grabbing'}`}
      >
        <div className="flex items-center gap-1 min-w-0">
          <Sun className="w-3 h-3 text-amber-600 shrink-0" />
          <div className="min-w-0 leading-tight">
            <div className="font-semibold truncate">{assign.employee_name}</div>
            <div className="flex items-center gap-1 text-[9px] text-slate-500">
              {showSectorBadge ? (
                <>
                  <span
                    className="w-1.5 h-1.5 rounded-xs shrink-0"
                    style={{ backgroundColor: priSector?.color_hex }}
                  />
                  <span>{priSector?.code}</span>
                  <span>·</span>
                  <span>{assign.is_override ? 'Folga manual' : 'Folga ciclo'}</span>
                </>
              ) : (
                <span>
                  {assign.is_override ? 'Folga manual *' : 'De folga no dia'}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {!showSectorBadge && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleDropAction(
                  {
                    employeeId: assign.employee_id,
                    sourceDayIndex: assign.day_index,
                    sourceType: 'FOLGA',
                    sourceSectorId: null,
                  },
                  assign.day_index,
                  { type: 'SECTOR', sectorId: assign.primary_sector_id }
                );
              }}
              title={`Escalar ${assign.employee_name} para trabalhar em ${priSector?.name || 'seu setor'} neste dia`}
              className="px-1 py-0.5 text-[9px] font-semibold text-slate-700 hover:text-slate-950 bg-white border border-slate-300 rounded opacity-0 group-hover:opacity-100 transition-opacity no-print"
            >
              Escalar
            </button>
          )}
          {assign.is_override && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleResetCell(assign.day_index, assign.employee_id, assign.employee_name);
              }}
              title="Voltar ao ciclo automático"
              className="p-0.5 text-amber-700 hover:text-amber-950 opacity-80 group-hover:opacity-100 no-print"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Compact Drag & Legend Bar */}
      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 no-print">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <ArrowRightLeft className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>
              Em cada setor você vê <strong className="text-slate-900">quem está trabalhando</strong>,{' '}
              <strong className="text-indigo-800">quem foi para outro setor</strong> e{' '}
              <strong className="text-slate-900">quem está de folga no dia</strong>.
            </span>
          </span>
          <span className="text-slate-400">·</span>
          <span>Arraste qualquer pessoa entre setores ou entre dias de folga.</span>
        </div>
        {!isAdminUnlocked && (
          <button
            type="button"
            onClick={onRequireAuth}
            className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 underline whitespace-nowrap"
          >
            <Lock className="w-3 h-3" /> Desbloquear para arrastar
          </button>
        )}
      </div>

      {/* Sector × Day Matrix Table */}
      <div className="overflow-x-auto print-table-wrap">
        <table className="w-full text-left border-collapse table-fixed min-w-[1120px]">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs">
              <th className="py-3 px-4 w-[180px] font-bold text-slate-900 border-r border-slate-200">
                Setor / Situação
              </th>
              {schedule.days.map((day) => {
                const dayWorking = schedule.assignments.filter(
                  (a) =>
                    a.day_index === day.day_index &&
                    (a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA')
                ).length;
                const dayOffCount = schedule.assignments.filter(
                  (a) =>
                    a.day_index === day.day_index &&
                    (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA')
                ).length;
                return (
                  <th
                    key={day.day_index}
                    className={`py-2.5 px-2.5 border-r last:border-r-0 border-slate-200 align-top ${
                      day.is_holiday ? 'bg-sky-50' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <button
                        type="button"
                        onClick={() => onSelectDayDetail?.(day.day_index)}
                        title="Abrir este dia em tela cheia (Por Dia)"
                        className="font-bold text-slate-900 hover:underline text-left"
                      >
                        {DAY_SHORT_NAMES[day.day_index]}
                      </button>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 font-normal">
                        {day.short_date}
                      </span>
                    </div>
                    {day.is_holiday ? (
                      <div className="text-[10px] font-bold text-sky-800 mt-0.5 truncate">
                        FECHADO · {day.holiday_name}
                      </div>
                    ) : !day.is_scheduled ? (
                      <div className="text-[10px] text-slate-400 font-normal mt-0.5">Sem escala</div>
                    ) : (
                      <div className="text-[10px] font-mono tabular-nums text-slate-500 font-normal mt-0.5">
                        {dayWorking} trab · {dayOffCount} folga
                      </div>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200">
            {/* One Row per Sector */}
            {visibleSectors.map((sector) => (
              <tr key={sector.id} className="align-top">
                <td className="p-3 bg-slate-50/70 border-r border-slate-200">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3 h-3 rounded-xs shrink-0"
                      style={{ backgroundColor: sector.color_hex }}
                    />
                    <span className="text-xs font-bold text-slate-900 leading-tight">
                      {sector.name}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
                    {sector.code} · Mín {sector.min_daily_staff}/dia
                  </div>
                  {sector.requires_signer && (
                    <div className="mt-0.5 text-[10px] text-indigo-700 font-medium">
                      Exige assinante
                    </div>
                  )}
                </td>

                {schedule.days.map((day) => {
                  const cellKey = `sec_${sector.id}_${day.day_index}`;
                  const slotKey = `${sector.id}_${day.day_index}`;
                  const workingCards = workingBySectorDay.get(slotKey) || [];
                  const inOtherSectorCards = inOtherSectorByPrimaryDay.get(slotKey) || [];
                  const offInSectorCards = dayOffByPrimarySectorDay.get(slotKey) || [];
                  const vacInSectorCards = vacationByPrimarySectorDay.get(slotKey) || [];
                  const metric = metricBySectorDay.get(slotKey);
                  const isDropOver = dragOverKey === cellKey;
                  const isCrit = metric?.status === 'CRITICO';

                  if (day.is_holiday) {
                    return (
                      <td
                        key={day.day_index}
                        className="p-2 bg-sky-50/50 border-r last:border-r-0 border-slate-200 text-center align-middle"
                      >
                        <span className="text-[10px] font-semibold text-sky-800">Feriado</span>
                      </td>
                    );
                  }

                  return (
                    <td
                      key={day.day_index}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverKey !== cellKey) setDragOverKey(cellKey);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                          setDragOverKey(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const payload = parseDropPayload(e);
                        setDragPayload(null);
                        setDragOverKey(null);
                        if (payload) {
                          handleDropAction(payload, day.day_index, {
                            type: 'SECTOR',
                            sectorId: sector.id,
                          });
                        }
                      }}
                      className={`p-2 border-r last:border-r-0 border-slate-200 transition-colors ${
                        isDropOver
                          ? 'bg-slate-200/70 ring-2 ring-inset ring-slate-900'
                          : isCrit
                            ? 'bg-rose-50/40'
                            : 'bg-white'
                      }`}
                    >
                      {/* Cell Coverage Header */}
                      {metric && metric.status !== 'SEM_ESCALA' && (
                        <div className="flex items-center justify-between gap-1 mb-1.5 pb-1 border-b border-slate-100 text-[10px] font-mono tabular-nums">
                          <span
                            className={`inline-flex items-center gap-0.5 font-bold ${
                              isCrit
                                ? 'text-rose-700'
                                : metric.status === 'ATENCAO'
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                            }`}
                          >
                            {isCrit ? (
                              <AlertTriangle className="w-2.5 h-2.5" />
                            ) : (
                              <CheckCircle2 className="w-2.5 h-2.5" />
                            )}
                            {metric.effective_present}/{metric.min_required}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {offInSectorCards.length > 0 && (
                              <span className="text-slate-500" title="Titulares de folga hoje">
                                {offInSectorCards.length} folga
                              </span>
                            )}
                            {metric.requires_signer && (
                              <span
                                className={
                                  metric.missing_signer
                                    ? 'text-rose-700 font-bold'
                                    : 'text-slate-500'
                                }
                              >
                                {metric.missing_signer
                                  ? 'S/ Assin.'
                                  : `Ass:${metric.signers_present}`}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {/* 1. Working in this sector today */}
                      <div className="space-y-1.5 min-h-[38px]">
                        {workingCards.length === 0 ? (
                          <div className="h-9 rounded border border-dashed border-slate-200 flex items-center justify-center text-[10px] text-slate-400">
                            {day.is_scheduled ? 'Ninguém trabalhando · Soltar aqui' : 'Sem escala'}
                          </div>
                        ) : (
                          workingCards.map((assign) => renderWorkingChip(assign))
                        )}
                      </div>

                      {/* 2. Titulares of this sector working in ANOTHER sector today */}
                      {day.is_scheduled && inOtherSectorCards.length > 0 && (
                        <div className="mt-2 pt-1.5 border-t border-dashed border-indigo-200 space-y-1">
                          <div className="text-[9px] font-bold text-indigo-800 flex items-center justify-between px-0.5">
                            <span>Em outro setor</span>
                            <span className="font-mono tabular-nums">
                              {inOtherSectorCards.length}
                            </span>
                          </div>
                          {inOtherSectorCards.map((assign) =>
                            renderInOtherSectorChip(assign, sector)
                          )}
                        </div>
                      )}

                      {/* 3. Titulares of this sector ON FOLGA (or Vacation) today */}
                      {day.is_scheduled &&
                        (offInSectorCards.length > 0 || vacInSectorCards.length > 0) && (
                          <div className="mt-2 pt-1.5 border-t border-dashed border-slate-200 space-y-1">
                            <div className="text-[9px] font-bold text-slate-500 flex items-center justify-between px-0.5">
                              <span>De folga no dia</span>
                              <span className="font-mono tabular-nums">
                                {offInSectorCards.length + vacInSectorCards.length}
                              </span>
                            </div>
                            {offInSectorCards.map((assign) => renderFolgaChip(assign, false))}
                            {vacInSectorCards.map((v) => (
                              <div
                                key={`vac_${v.employee_id}_${v.day_index}`}
                                className="px-2 py-1 rounded border border-amber-200 bg-amber-50/80 text-[10px] text-amber-950 flex items-center justify-between"
                              >
                                <span className="font-semibold truncate">{v.employee_name}</span>
                                <span className="text-[9px] font-bold text-amber-800 shrink-0">
                                  Férias
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                    </td>
                  );
                })}
              </tr>
            ))}

            {/* CONSOLIDATED FOLGA DO DIA Row */}
            <tr className="align-top bg-slate-100/70 border-t-2 border-slate-300">
              <td className="p-3 border-r border-slate-200">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Sun className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>Folga do Dia (Geral)</span>
                </div>
                <div className="text-[10px] text-slate-500 mt-1 leading-snug">
                  Resumo de todos em folga no dia (arraste para cá para dar folga ou entre dias para trocar)
                </div>
              </td>

              {schedule.days.map((day) => {
                const cellKey = `folga_${day.day_index}`;
                const offList = dayOffByDay.get(day.day_index) || [];
                const isDropOver = dragOverKey === cellKey;

                if (day.is_holiday) {
                  return (
                    <td
                      key={day.day_index}
                      className="p-2 bg-sky-50/50 border-r last:border-r-0 border-slate-200 text-center align-middle"
                    >
                      <span className="text-[10px] text-sky-700">—</span>
                    </td>
                  );
                }

                return (
                  <td
                    key={day.day_index}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverKey !== cellKey) setDragOverKey(cellKey);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                        setDragOverKey(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const payload = parseDropPayload(e);
                      setDragPayload(null);
                      setDragOverKey(null);
                      if (payload) {
                        handleDropAction(payload, day.day_index, { type: 'FOLGA' });
                      }
                    }}
                    className={`p-2 border-r last:border-r-0 border-slate-200 transition-colors ${
                      isDropOver ? 'bg-slate-200 ring-2 ring-inset ring-slate-900' : ''
                    }`}
                  >
                    <div className="space-y-1.5 min-h-[44px]">
                      {offList.length === 0 ? (
                        <div className="h-10 rounded border border-dashed border-slate-300 flex items-center justify-center text-[10px] text-slate-400">
                          Sem folgas
                        </div>
                      ) : (
                        offList.map((assign) => renderFolgaChip(assign, true))
                      )}
                    </div>
                  </td>
                );
              })}
            </tr>

            {/* EM FÉRIAS Row (shown only if anyone is on vacation this week) */}
            {hasAnyVacation && (
              <tr className="align-top bg-amber-50/40">
                <td className="p-3 border-r border-slate-200">
                  <div className="text-xs font-bold text-amber-950">Em Férias (Geral)</div>
                  <div className="text-[10px] text-amber-800 mt-0.5">Afastados nesta semana</div>
                </td>
                {schedule.days.map((day) => {
                  const vacList = vacationByDay.get(day.day_index) || [];
                  return (
                    <td
                      key={day.day_index}
                      className="p-2 border-r last:border-r-0 border-slate-200 space-y-1"
                    >
                      {vacList.length === 0 ? (
                        <span className="text-[10px] text-slate-400">—</span>
                      ) : (
                        vacList.map((v) => {
                          const pSec = sectorMap.get(v.primary_sector_id);
                          return (
                            <div
                              key={v.employee_id}
                              className="px-2 py-1 rounded border border-amber-200 bg-amber-50 text-[11px] text-amber-950"
                            >
                              <div className="font-semibold truncate">{v.employee_name}</div>
                              <div className="text-[9px] text-amber-800">{pSec?.code} · Férias</div>
                            </div>
                          );
                        })
                      )}
                    </td>
                  );
                })}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
