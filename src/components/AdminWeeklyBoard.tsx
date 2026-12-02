import React, { useState, useMemo, useEffect } from 'react';
import {
  Sector,
  Employee,
  WeekScheduleResponse,
  DailyAssignment,
  DAY_SHORT_NAMES,
  DayIndex,
} from '../types';
import { MonthlyScheduleView } from './MonthlyScheduleView';
import { SectorDragDropBoard } from './SectorDragDropBoard';
import { WeeklySectorMatrixDragBoard } from './WeeklySectorMatrixDragBoard';
import { BySectorScheduleView } from './BySectorScheduleView';
import { ByEmployeeScheduleView } from './ByEmployeeScheduleView';
import { ClearScheduleModal, ClearScheduleScope } from './ClearScheduleModal';
import {
  Sparkles,
  RotateCcw,
  FastForward,
  Lock,
  Unlock,
  X,
  Calendar,
  CalendarRange,
  MousePointerClick,
  Paintbrush,
  ArrowLeftRight,
  Undo2,
  Copy,
  Printer,
  Search,
  Layers,
  List,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  Columns3,
  Trash2,
  Play,
  CalendarOff,
  Building2,
  UserCheck,
  Table2,
} from 'lucide-react';

type BoardPeriodMode = 'SEMANAL' | 'POR_DIA' | 'MENSAL' | 'POR_SETOR' | 'POR_FUNCIONARIO';
type WeeklyDisplayMode = 'QUADRO_SETORES' | 'GRADE_FUNCIONARIOS';
type WeeklyEditTool = 'DETAIL' | 'PAINT_OFF' | 'PAINT_WORK' | 'PAINT_ASSIST' | 'PAINT_RESET' | 'SWAP_2_CLICKS';

interface UndoEntry {
  week_start: string;
  day_index: DayIndex;
  employee_id: number;
  employee_name: string;
  previous_was_override: boolean;
  previous_status: string;
  previous_sector_id: number;
  previous_note: string;
}

interface AdminWeeklyBoardProps {
  cartorioName: string;
  sectors: Sector[];
  employees: Employee[];
  schedule: WeekScheduleResponse;
  isAdminUnlocked: boolean;
  adminPassword: string;
  aiLoading: boolean;
  aiReport: any | null;
  onChangeWeek: (newWeekStart: string) => void;
  onRunAiDistribution: (customGoal?: string) => void;
  onRequireAuth: () => void;
  onRefresh: () => void;
}

export const AdminWeeklyBoard: React.FC<AdminWeeklyBoardProps> = ({
  cartorioName,
  sectors,
  employees,
  schedule,
  isAdminUnlocked,
  adminPassword,
  aiLoading,
  aiReport,
  onChangeWeek,
  onRunAiDistribution,
  onRequireAuth,
  onRefresh,
}) => {
  const [periodMode, setPeriodMode] = useState<BoardPeriodMode>('SEMANAL');
  const [weeklyDisplayMode, setWeeklyDisplayMode] = useState<WeeklyDisplayMode>('QUADRO_SETORES');
  const [focusedDayIndex, setFocusedDayIndex] = useState<DayIndex>(0);
  const [showSummaryPanel, setShowSummaryPanel] = useState<boolean>(true);
  const [showAiPanel, setShowAiPanel] = useState<boolean>(false);

  // Filters & Layout
  const [filterSectorId, setFilterSectorId] = useState<number | 'ALL'>('ALL');
  const [highlightedDay, setHighlightedDay] = useState<DayIndex | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [groupBySector, setGroupBySector] = useState<boolean>(true);

  // Commercial Quick-Edit State
  const [editTool, setEditTool] = useState<WeeklyEditTool>('DETAIL');
  const [paintAssistSectorId, setPaintAssistSectorId] = useState<number>(sectors[0]?.id || 1);
  const [swapFirstCell, setSwapFirstCell] = useState<{
    employee: Employee;
    assignment: DailyAssignment;
  } | null>(null);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [busyCellKey, setBusyCellKey] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<boolean>(false);
  const [feedbackToast, setFeedbackToast] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  // Detail Modal State
  const [selectedCell, setSelectedCell] = useState<{
    assignment: DailyAssignment;
    employee: Employee;
  } | null>(null);
  const [cellStatus, setCellStatus] = useState<'TRABALHANDO' | 'ASSISTENCIA' | 'FOLGA_TROCADA'>('TRABALHANDO');
  const [cellSectorId, setCellSectorId] = useState<number>(1);
  const [cellNote, setCellNote] = useState<string>('');
  const [savingCell, setSavingCell] = useState(false);

  const [clearModalOpen, setClearModalOpen] = useState<boolean>(false);
  const [clearModalScope, setClearModalScope] = useState<ClearScheduleScope>('SEMANAL');

  const [customAiGoal, setCustomAiGoal] = useState(
    'Respeitar rigorosamente férias e feriados, observar as escalas das semanas anteriores para distribuir as folgas corretamente de segunda a sábado, garantir pelo menos 1 escrevente que assina por dia em cada setor e equilibrar assistências respeitando a ordem de prioridade.'
  );

  useEffect(() => {
    if (sectors.length > 0 && !sectors.some((s) => s.id === paintAssistSectorId)) {
      setPaintAssistSectorId(sectors[0].id);
    }
  }, [sectors, paintAssistSectorId]);

  useEffect(() => {
    // Clear pending 2-click swap when switching weeks or tools
    setSwapFirstCell(null);
  }, [schedule.week_start, editTool]);

  const showToast = (text: string, type: 'info' | 'error' = 'info') => {
    setFeedbackToast({ type, text });
    setTimeout(() => {
      setFeedbackToast((prev) => (prev && prev.text === text ? null : prev));
    }, 3200);
  };

  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s])), [sectors]);
  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const filteredEmployees = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return employees.filter((e) => {
      if (!e.active) return false;
      if (filterSectorId !== 'ALL' && e.primary_sector_id !== filterSectorId) return false;
      if (q && !e.name.toLowerCase().includes(q) && !e.role.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [employees, filterSectorId, searchTerm]);

  const employeeGroups = useMemo(() => {
    if (!groupBySector) {
      return [{ sector: null as Sector | null, members: filteredEmployees }];
    }
    const groups: { sector: Sector | null; members: Employee[] }[] = [];
    for (const sec of sectors) {
      const members = filteredEmployees.filter((e) => e.primary_sector_id === sec.id);
      if (members.length > 0) {
        groups.push({ sector: sec, members });
      }
    }
    return groups;
  }, [groupBySector, sectors, filteredEmployees]);

  // Fast assignment map: `${empId}_${dayIdx}` -> DailyAssignment
  const assignmentMap = useMemo(() => {
    const map = new Map<string, DailyAssignment>();
    for (const a of schedule.assignments) {
      map.set(`${a.employee_id}_${a.day_index}`, a);
    }
    return map;
  }, [schedule.assignments]);

  // Daily summary metrics across the whole notary office (Monday..Saturday)
  const dailyOfficeSummary = useMemo(() => {
    return schedule.days.map((day) => {
      const dayAssigns = schedule.assignments.filter((a) => a.day_index === day.day_index);
      const dayMetrics = schedule.sector_metrics.filter((m) => m.day_index === day.day_index);
      const working = dayAssigns.filter((a) => a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA').length;
      const assistances = dayAssigns.filter((a) => a.is_assistance).length;
      const offCount = dayAssigns.filter((a) => a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA').length;
      const vacCount = dayAssigns.filter((a) => a.status === 'FERIAS').length;
      const criticalSectors = dayMetrics.filter((m) => m.status === 'CRITICO');
      const missingSignerSectors = dayMetrics.filter((m) => m.missing_signer);
      const warningSectors = dayMetrics.filter((m) => m.status === 'ATENCAO');
      return {
        day,
        working,
        assistances,
        offCount,
        vacCount,
        criticalCount: criticalSectors.length,
        missingSignerCount: missingSignerSectors.length,
        warningCount: warningSectors.length,
        criticalNames: criticalSectors.map((m) => sectorMap.get(m.sector_id)?.code || m.sector_name),
      };
    });
  }, [schedule, sectorMap]);

  const manualOverridesCount = useMemo(
    () => schedule.assignments.filter((a) => a.is_override).length,
    [schedule.assignments]
  );

  const shiftWeek = (deltaWeeks: number) => {
    const [y, m, d] = schedule.week_start.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaWeeks * 7, 12, 0, 0));
    const ny = dt.getUTCFullYear();
    const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const nd = String(dt.getUTCDate()).padStart(2, '0');
    onChangeWeek(`${ny}-${nm}-${nd}`);
  };

  const handleShiftCycleStep = async (delta: number) => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    setActionBusy(true);
    try {
      await fetch('/api/cycle/shift', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          delta,
          week_start: schedule.week_start,
        }),
      });
      showToast('Ciclo rotativo da equipe avançado em +1 dia.');
      onRefresh();
    } finally {
      setActionBusy(false);
    }
  };

  const handleResetWeek = async () => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    setActionBusy(true);
    try {
      await fetch('/api/schedule/reset-week', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({ week_start: schedule.week_start }),
      });
      setUndoStack([]);
      showToast('Semana restaurada para o ciclo automático padrão.');
      onRefresh();
    } finally {
      setActionBusy(false);
    }
  };

  const handleCopyPreviousWeek = async () => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    setActionBusy(true);
    try {
      const res = await fetch('/api/schedule/copy-previous-week', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({ week_start: schedule.week_start }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao copiar semana anterior.');
      if (data.copied_count === 0) {
        showToast(data.message || 'A semana anterior não tinha ajustes manuais para copiar.');
      } else {
        showToast(`${data.copied_count} ajuste(s) manuais copiados da semana anterior.`);
      }
      onRefresh();
    } catch (err: any) {
      showToast(err.message || 'Erro ao copiar semana.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const pushUndo = (assignment: DailyAssignment, employee: Employee) => {
    setUndoStack((prev) => [
      ...prev.slice(-19),
      {
        week_start: schedule.week_start,
        day_index: assignment.day_index,
        employee_id: employee.id,
        employee_name: employee.name,
        previous_was_override: assignment.is_override,
        previous_status: assignment.status,
        previous_sector_id: assignment.assigned_sector_id,
        previous_note: assignment.note || '',
      },
    ]);
  };

  const handleUndoLast = async () => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setActionBusy(true);
    try {
      if (!last.previous_was_override) {
        await fetch('/api/schedule/clear-override', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-password': adminPassword,
          },
          body: JSON.stringify({
            week_start: last.week_start,
            day_index: last.day_index,
            employee_id: last.employee_id,
          }),
        });
      } else {
        await fetch('/api/schedule/override', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-password': adminPassword,
          },
          body: JSON.stringify({
            week_start: last.week_start,
            day_index: last.day_index,
            employee_id: last.employee_id,
            status: last.previous_status,
            assigned_sector_id: last.previous_sector_id,
            note: last.previous_note,
          }),
        });
      }
      setUndoStack((prev) => prev.slice(0, -1));
      showToast(`Alteração desfeita para ${last.employee_name.split(' ')[0]} (${DAY_SHORT_NAMES[last.day_index]}).`);
      onRefresh();
    } finally {
      setActionBusy(false);
    }
  };

  const handleCellInteraction = async (assignment: DailyAssignment, employee: Employee) => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    if (assignment.status === 'FERIAS' || assignment.status === 'FERIADO') return;

    // Mode 1: Detail Modal
    if (editTool === 'DETAIL') {
      setSelectedCell({ assignment, employee });
      setCellStatus(
        assignment.status === 'FOLGA_CICLO' || assignment.status === 'FOLGA_TROCADA'
          ? 'FOLGA_TROCADA'
          : assignment.is_assistance
          ? 'ASSISTENCIA'
          : 'TRABALHANDO'
      );
      setCellSectorId(assignment.assigned_sector_id);
      setCellNote(assignment.note || '');
      return;
    }

    // Mode 2: 2-Click Quick Swap
    if (editTool === 'SWAP_2_CLICKS') {
      if (!swapFirstCell) {
        setSwapFirstCell({ employee, assignment });
        showToast(
          `1º clique: ${employee.name.split(' ')[0]} (${DAY_SHORT_NAMES[assignment.day_index]}). Agora clique na 2ª célula para trocar.`
        );
        return;
      }

      if (
        swapFirstCell.employee.id === employee.id &&
        swapFirstCell.assignment.day_index === assignment.day_index
      ) {
        setSwapFirstCell(null);
        return;
      }

      const key = `${employee.id}_${assignment.day_index}`;
      setBusyCellKey(key);
      try {
        const res = await fetch('/api/schedule/quick-swap-cells', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-password': adminPassword,
          },
          body: JSON.stringify({
            week_start: schedule.week_start,
            first: {
              employee_id: swapFirstCell.employee.id,
              day_index: swapFirstCell.assignment.day_index,
            },
            second: {
              employee_id: employee.id,
              day_index: assignment.day_index,
            },
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao executar troca.');
        showToast(
          swapFirstCell.employee.id === employee.id
            ? `Escala de ${employee.name.split(' ')[0]} trocada entre ${DAY_SHORT_NAMES[swapFirstCell.assignment.day_index]} e ${DAY_SHORT_NAMES[assignment.day_index]}.`
            : `Troca concluída entre ${swapFirstCell.employee.name.split(' ')[0]} e ${employee.name.split(' ')[0]}.`
        );
        setSwapFirstCell(null);
        onRefresh();
      } catch (err: any) {
        showToast(err.message || 'Erro na troca rápida.', 'error');
        setSwapFirstCell(null);
      } finally {
        setBusyCellKey(null);
      }
      return;
    }

    // Mode 3: 1-Click Direct Paint Brushes
    const cellKey = `${employee.id}_${assignment.day_index}`;
    setBusyCellKey(cellKey);
    pushUndo(assignment, employee);

    try {
      if (editTool === 'PAINT_RESET') {
        await fetch('/api/schedule/clear-override', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-password': adminPassword,
          },
          body: JSON.stringify({
            week_start: schedule.week_start,
            day_index: assignment.day_index,
            employee_id: employee.id,
          }),
        });
        showToast(`${employee.name.split(' ')[0]} (${DAY_SHORT_NAMES[assignment.day_index]}) voltou ao ciclo.`);
      } else {
        const nextStatus =
          editTool === 'PAINT_OFF'
            ? 'FOLGA_TROCADA'
            : editTool === 'PAINT_ASSIST' && paintAssistSectorId !== employee.primary_sector_id
            ? 'ASSISTENCIA'
            : 'TRABALHANDO';
        const nextSectorId = nextStatus === 'ASSISTENCIA' ? paintAssistSectorId : employee.primary_sector_id;
        const nextNote =
          nextStatus === 'FOLGA_TROCADA'
            ? 'Folga definida pelo pincel rápido'
            : nextStatus === 'ASSISTENCIA'
            ? `Assistência para ${sectorMap.get(nextSectorId)?.name || ''}`
            : 'Atuação no setor titular';

        await fetch('/api/schedule/override', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-password': adminPassword,
          },
          body: JSON.stringify({
            week_start: schedule.week_start,
            day_index: assignment.day_index,
            employee_id: employee.id,
            status: nextStatus,
            assigned_sector_id: nextSectorId,
            note: nextNote,
          }),
        });
        showToast(
          `${employee.name.split(' ')[0]} (${DAY_SHORT_NAMES[assignment.day_index]}): ${
            nextStatus === 'FOLGA_TROCADA'
              ? 'Folga'
              : nextStatus === 'ASSISTENCIA'
              ? `Assistência → ${sectorMap.get(nextSectorId)?.code}`
              : sectorMap.get(employee.primary_sector_id)?.code
          }`
        );
      }
      onRefresh();
    } catch (err: any) {
      showToast(err.message || 'Erro ao atualizar célula.', 'error');
    } finally {
      setBusyCellKey(null);
    }
  };

  const handleSaveCellOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCell) return;
    setSavingCell(true);
    pushUndo(selectedCell.assignment, selectedCell.employee);
    try {
      const targetSecId =
        cellStatus === 'TRABALHANDO' || cellStatus === 'FOLGA_TROCADA'
          ? selectedCell.employee.primary_sector_id
          : Number(cellSectorId);

      await fetch('/api/schedule/override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: schedule.week_start,
          day_index: selectedCell.assignment.day_index,
          employee_id: selectedCell.employee.id,
          status: cellStatus,
          assigned_sector_id: targetSecId,
          note:
            cellNote ||
            (cellStatus === 'ASSISTENCIA'
              ? `Alocado em assistência para ${sectorMap.get(targetSecId)?.name}`
              : cellStatus === 'FOLGA_TROCADA'
              ? 'Folga definida pela gestão'
              : 'Atuação no setor titular'),
        }),
      });
      setSelectedCell(null);
      showToast('Alocação salva com sucesso.');
      onRefresh();
    } finally {
      setSavingCell(false);
    }
  };

  const handleClearSelectedCellOverride = async () => {
    if (!selectedCell) return;
    setSavingCell(true);
    pushUndo(selectedCell.assignment, selectedCell.employee);
    try {
      await fetch('/api/schedule/clear-override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: schedule.week_start,
          day_index: selectedCell.assignment.day_index,
          employee_id: selectedCell.employee.id,
        }),
      });
      setSelectedCell(null);
      showToast('Célula restaurada para o ciclo automático.');
      onRefresh();
    } finally {
      setSavingCell(false);
    }
  };

  const handleGenerateWeek = async () => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    setActionBusy(true);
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
      showToast(data.message || 'Escala da semana gerada com sucesso.');
      onRefresh();
    } catch (err: any) {
      showToast(err.message || 'Erro ao gerar escala da semana.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Primary Schedule Builder Header: 5 Unified Management Views */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 no-print">
        <div>
          <div className="text-xs text-slate-500">
            {cartorioName} · Central de Gestão e Alocação de Escalas
          </div>
          <h1 className="text-xl font-bold text-slate-900 font-display mt-0.5">
            {periodMode === 'SEMANAL'
              ? 'Quadro da Semana (Setores, Folgas e Arrastar)'
              : periodMode === 'POR_DIA'
                ? 'Quadro de Trabalho por Dia (Arrastar entre Setores)'
                : periodMode === 'MENSAL'
                  ? 'Calendário e Grade da Escala Mensal'
                  : periodMode === 'POR_SETOR'
                    ? 'Gestão por Setor (Titulares, Folgas e Reforço 1ª/2ª/3ª Ajuda)'
                    : 'Gestão por Funcionário (Semana, Mês e Próximas 6 Semanas)'}
          </h1>
        </div>

        {/* 5-Lens Segmented Switcher */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setPeriodMode('SEMANAL')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                periodMode === 'SEMANAL'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Por Semana
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('POR_DIA')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                periodMode === 'POR_DIA'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              Por Dia
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('MENSAL')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                periodMode === 'MENSAL'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarRange className="w-3.5 h-3.5" />
              Por Mês
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('POR_SETOR')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                periodMode === 'POR_SETOR'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Por Setor
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('POR_FUNCIONARIO')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                periodMode === 'POR_FUNCIONARIO'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              Por Funcionário
            </button>
          </div>

          {periodMode === 'SEMANAL' ? (
            <button
              type="button"
              onClick={() => setShowAiPanel((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                showAiPanel
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              IA Semanal
            </button>
          ) : null}
        </div>
      </div>

      {/* Feedback Toast for Non-Weekly Views */}
      {periodMode !== 'SEMANAL' && feedbackToast && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs font-medium flex items-center justify-between gap-2 no-print ${
            feedbackToast.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <span>{feedbackToast.text}</span>
          <button
            type="button"
            onClick={() => setFeedbackToast(null)}
            className="p-0.5 opacity-70 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* MONTHLY MODE */}
      {periodMode === 'MENSAL' ? (
        <MonthlyScheduleView
          cartorioName={cartorioName}
          sectors={sectors}
          employees={employees}
          initialWeekStart={schedule.week_start}
          isAdminUnlocked={isAdminUnlocked}
          adminPassword={adminPassword}
          onOpenWeekInWeeklyView={(wk) => {
            onChangeWeek(wk);
            setPeriodMode('SEMANAL');
          }}
          onOpenDayInDailyView={(wk, dIdx) => {
            if (wk !== schedule.week_start) {
              onChangeWeek(wk);
            }
            setFocusedDayIndex(dIdx);
            setPeriodMode('POR_DIA');
          }}
          onRequireAuth={onRequireAuth}
          onDataChanged={onRefresh}
        />
      ) : periodMode === 'POR_DIA' ? (
        <SectorDragDropBoard
          cartorioName={cartorioName}
          sectors={sectors}
          employees={employees}
          schedule={schedule}
          isAdminUnlocked={isAdminUnlocked}
          adminPassword={adminPassword}
          initialDayIndex={focusedDayIndex}
          onChangeWeek={onChangeWeek}
          onRequireAuth={onRequireAuth}
          onRefresh={onRefresh}
          onNotify={showToast}
          onOpenClearModal={() => {
            setClearModalScope('SEMANAL');
            setClearModalOpen(true);
          }}
        />
      ) : periodMode === 'POR_SETOR' ? (
        <BySectorScheduleView
          cartorioName={cartorioName}
          sectors={sectors}
          employees={employees}
          schedule={schedule}
          isAdminUnlocked={isAdminUnlocked}
          adminPassword={adminPassword}
          initialSectorId={filterSectorId !== 'ALL' ? filterSectorId : undefined}
          onChangeWeek={onChangeWeek}
          onRequireAuth={onRequireAuth}
          onRefresh={onRefresh}
          onNotify={showToast}
          onOpenClearModal={() => {
            setClearModalScope('SEMANAL');
            setClearModalOpen(true);
          }}
          onOpenDayView={(dIdx) => {
            setFocusedDayIndex(dIdx);
            setPeriodMode('POR_DIA');
          }}
        />
      ) : periodMode === 'POR_FUNCIONARIO' ? (
        <ByEmployeeScheduleView
          cartorioName={cartorioName}
          sectors={sectors}
          employees={employees}
          schedule={schedule}
          isAdminUnlocked={isAdminUnlocked}
          adminPassword={adminPassword}
          onChangeWeek={onChangeWeek}
          onRequireAuth={onRequireAuth}
          onRefresh={onRefresh}
          onNotify={showToast}
          onOpenDayView={(dIdx) => {
            setFocusedDayIndex(dIdx);
            setPeriodMode('POR_DIA');
          }}
        />
      ) : (
        /* WEEKLY MODE */
        <>
          {/* Print-Only Header for Weekly Builder */}
          <div className="print-only border-b-2 border-slate-900 pb-3 mb-4">
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-[11px] font-semibold text-slate-600">{cartorioName}</div>
                <h1 className="text-lg font-bold text-slate-900">
                  Escala Semanal da Equipe — {schedule.days[0]?.short_date} a {schedule.days[5]?.short_date}
                </h1>
                <div className="text-xs text-slate-600 mt-0.5">
                  {schedule.cycle_step_label} · Saúde operacional: {schedule.summary.overall_health_pct}% ·{' '}
                  {filteredEmployees.length} colaboradores
                </div>
              </div>
              <div className="text-right text-[10px] text-slate-500 font-mono tabular-nums">
                Impresso em {new Date().toLocaleDateString('pt-BR')}
              </div>
            </div>
          </div>

          {/* Expandable Gemini AI Optimization Drawer */}
          {(showAiPanel || aiReport) && (
            <div className="bg-white border border-slate-300 rounded-xl p-5 space-y-4 no-print">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500">Distribuição Inteligente (Gemini AI)</div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Organizar Folgas, Assinaturas e Assistências Automaticamente
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAiPanel(false)}
                  className="text-xs text-slate-500 hover:text-slate-900 underline self-start md:self-auto"
                >
                  Ocultar painel IA
                </button>
              </div>

              <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
                <input
                  type="text"
                  value={customAiGoal}
                  onChange={(e) => setCustomAiGoal(e.target.value)}
                  placeholder="Instrução para a IA distribuir os funcionários..."
                  className="flex-1 px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900"
                />
                <button
                  type="button"
                  onClick={() => onRunAiDistribution(customAiGoal)}
                  disabled={aiLoading}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {!isAdminUnlocked && <Lock className="w-3.5 h-3.5" />}
                  <Sparkles className="w-4 h-4" />
                  {aiLoading ? 'Distribuindo com IA...' : 'Executar Distribuição IA'}
                </button>
              </div>

              {aiReport && (
                <div className="pt-4 border-t border-slate-200 space-y-3">
                  <div className="text-xs text-slate-600">
                    Risco Semanal Avaliado: <strong className="text-slate-900">{aiReport.nivel_risco_semanal}</strong>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">{aiReport.resumo_executivo}</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {Array.isArray(aiReport.analise_duplas_e_ferias) && aiReport.analise_duplas_e_ferias.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 space-y-1">
                        <div className="text-xs font-bold text-slate-900">Duplas & Férias</div>
                        <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                          {aiReport.analise_duplas_e_ferias.map((item: string, i: number) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {Array.isArray(aiReport.dicas_operacionais) && aiReport.dicas_operacionais.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 space-y-1">
                        <div className="text-xs font-bold text-slate-900">Recomendações Táticas</div>
                        <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                          {aiReport.dicas_operacionais.map((item: string, i: number) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* LIVE INTERACTIVE WEEKLY SUMMARY PANEL (Resumo da Semana — only when schedule exists) */}
          {schedule.is_scheduled && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
            {/* Summary Header with Collapse Toggle */}
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-sm font-bold text-slate-900">
                  Resumo da Semana ({schedule.days[0]?.short_date} a {schedule.days[5]?.short_date})
                </h2>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  Saúde: <strong className="text-slate-900">{schedule.summary.overall_health_pct}%</strong>
                  {' · '}
                  Assistências: <strong className="text-slate-900">{schedule.summary.total_assistances_allocated}</strong>
                  {' · '}
                  Ajustes manuais: <strong className="text-slate-900">{manualOverridesCount}</strong>
                  {schedule.summary.total_holidays_in_week > 0 && (
                    <>
                      {' · '}
                      <strong className="text-sky-800">{schedule.summary.total_holidays_in_week} feriado(s)</strong>
                    </>
                  )}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setShowSummaryPanel((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
              >
                {showSummaryPanel ? (
                  <>
                    Recolher Resumo <ChevronUp className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    Expandir Resumo <ChevronDown className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>

            {showSummaryPanel && (
              <div className="p-5 space-y-5">
                {/* 4 Flat Metrics Row */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-4 border-b border-slate-200">
                  <div>
                    <div className="text-xs text-slate-500">Saúde Operacional & Assinaturas</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {schedule.summary.overall_health_pct}%
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      {schedule.summary.total_missing_signer_slots > 0 ? (
                        <span className="text-rose-700 font-semibold">
                          {schedule.summary.total_missing_signer_slots} dia(s) sem escrevente que assina
                        </span>
                      ) : schedule.summary.total_critical_slots === 0 ? (
                        <span className="text-emerald-700 font-medium">Assinaturas e mínimo ok</span>
                      ) : (
                        <span className="text-rose-700 font-semibold">
                          {schedule.summary.total_critical_slots} setor(es)/dia com déficit
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs text-slate-500">Ciclo Rotativo (Seg → Sáb)</div>
                    <div className="text-sm font-bold text-slate-900 mt-1 truncate">
                      {schedule.cycle_step_label}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Folga avança +1 dia automaticamente por semana
                    </div>
                  </div>

                  <div>
                    <div className="text-xs text-slate-500">Assistências & Ajustes Manuais</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {schedule.summary.total_assistances_allocated}{' '}
                      <span className="text-xs font-normal text-slate-500">assist.</span> · {manualOverridesCount}{' '}
                      <span className="text-xs font-normal text-slate-500">manuais</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Recalculado em tempo real a cada clique
                    </div>
                  </div>

                  <div>
                    <div className="text-xs text-slate-500">Duplas Conjuntas & Férias</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {schedule.summary.paired_couples_matched}/{schedule.summary.paired_couples_total}{' '}
                      <span className="text-xs font-normal text-slate-500">duplas</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {schedule.summary.employees_on_vacation} colaborador(es) em férias na semana
                    </div>
                  </div>
                </div>

                {/* Day-by-Day Office Summary Strip (Click any day to highlight column in grid) */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="text-xs font-bold text-slate-900">
                      Resumo Diário do Cartório (Clique em um dia para destacar na grade)
                    </div>
                    {highlightedDay !== null && (
                      <button
                        type="button"
                        onClick={() => setHighlightedDay(null)}
                        className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline"
                      >
                        Limpar destaque do dia
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {dailyOfficeSummary.map((dSum) => {
                      const isHi = highlightedDay === dSum.day.day_index;
                      const hasIssue = !dSum.day.is_holiday && (dSum.criticalCount > 0 || dSum.missingSignerCount > 0);
                      return (
                        <button
                          key={dSum.day.day_index}
                          type="button"
                          onClick={() =>
                            setHighlightedDay(isHi ? null : dSum.day.day_index)
                          }
                          className={`text-left p-3 rounded-lg border transition-all ${
                            isHi
                              ? 'ring-2 ring-slate-900 border-slate-900 bg-slate-50'
                              : dSum.day.is_holiday
                              ? 'bg-sky-50/80 border-sky-200 hover:border-sky-400'
                              : hasIssue
                              ? 'bg-rose-50/50 border-rose-200 hover:border-rose-400'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-bold text-slate-900">
                              {DAY_SHORT_NAMES[dSum.day.day_index]}
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-slate-500">
                              {dSum.day.short_date}
                            </span>
                          </div>

                          {dSum.day.is_holiday ? (
                            <div className="mt-1.5">
                              <div className="text-[11px] font-bold text-sky-900">FECHADO</div>
                              <div className="text-[10px] text-sky-700 truncate">{dSum.day.holiday_name}</div>
                            </div>
                          ) : (
                            <div className="mt-1.5 space-y-1">
                              <div className="text-[11px] font-mono tabular-nums text-slate-800">
                                <strong>{dSum.working}</strong> trab · <strong>{dSum.offCount}</strong> folga
                              </div>
                              <div className="text-[10px] flex items-center gap-1">
                                {hasIssue ? (
                                  <span className="text-rose-700 font-semibold flex items-center gap-1 truncate">
                                    <AlertTriangle className="w-3 h-3 shrink-0" />
                                    {dSum.missingSignerCount > 0
                                      ? `${dSum.missingSignerCount} s/ assinatura`
                                      : `Déficit: ${dSum.criticalNames.join(', ')}`}
                                  </span>
                                ) : (
                                  <span className="text-emerald-700 font-medium flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                                    Todos setores OK
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Sector Impact Thermometer (Click sector to filter, click day cell to filter sector + highlight day) */}
                <div className="pt-3 border-t border-slate-200">
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="text-xs font-bold text-slate-900">
                      Cobertura por Setor na Semana (Clique no setor ou em um dia crítico para ajustar)
                    </div>
                    {filterSectorId !== 'ALL' && (
                      <button
                        type="button"
                        onClick={() => setFilterSectorId('ALL')}
                        className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline"
                      >
                        Mostrar todos os setores
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-2.5">
                    {sectors.map((sec) => {
                      const secMetrics = schedule.sector_metrics.filter((m) => m.sector_id === sec.id);
                      const isSelected = filterSectorId === sec.id;

                      return (
                        <div
                          key={sec.id}
                          onClick={() => setFilterSectorId(isSelected ? 'ALL' : sec.id)}
                          className={`p-3 rounded-lg border cursor-pointer transition-all ${
                            isSelected
                              ? 'ring-2 ring-slate-900 border-slate-900 bg-slate-50'
                              : 'border-slate-200 hover:border-slate-300 bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-xs shrink-0"
                                style={{ backgroundColor: sec.color_hex }}
                              />
                              <span className="text-xs font-bold text-slate-900 truncate">{sec.name}</span>
                            </div>
                            <span className="text-[10px] font-mono tabular-nums text-slate-500 shrink-0">
                              Mín {sec.min_daily_staff}
                            </span>
                          </div>

                          <div className="grid grid-cols-6 gap-1 mt-2 pt-2 border-t border-slate-100 text-center">
                            {secMetrics.map((m) => (
                              <button
                                key={m.day_index}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setFilterSectorId(sec.id);
                                  setHighlightedDay(m.day_index);
                                }}
                                className={`py-1 rounded text-[10px] font-mono tabular-nums font-semibold transition-colors ${
                                  m.status === 'FERIADO'
                                    ? 'bg-sky-100 text-sky-900'
                                    : m.status === 'CRITICO'
                                    ? 'bg-rose-100 text-rose-800 hover:bg-rose-200'
                                    : m.status === 'ATENCAO'
                                    ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                                    : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                }`}
                                title={
                                  m.is_holiday
                                    ? `${DAY_SHORT_NAMES[m.day_index]}: Feriado (${m.holiday_name})`
                                    : `${sec.name} (${DAY_SHORT_NAMES[m.day_index]}): ${m.effective_present}/${m.min_required}${
                                        m.requires_signer ? ` · Assinam: ${m.signers_present}` : ''
                                      }`
                                }
                              >
                                <div>{DAY_SHORT_NAMES[m.day_index].slice(0, 1)}</div>
                                {m.is_holiday ? (
                                  <div className="text-[9px]">FER</div>
                                ) : (
                                  <>
                                    <div>{m.effective_present}</div>
                                    {m.requires_signer && (
                                      <div
                                        className={`text-[8px] ${
                                          m.missing_signer ? 'text-rose-950 font-bold' : 'opacity-75'
                                        }`}
                                      >
                                        {m.missing_signer ? 'S/A' : `A${m.signers_present}`}
                                      </div>
                                    )}
                                  </>
                                )}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
          )}

          {/* Feedback Toast */}
          {feedbackToast && (
            <div
              className={`px-4 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between no-print ${
                feedbackToast.type === 'error'
                  ? 'bg-rose-50 border border-rose-300 text-rose-900'
                  : 'bg-slate-900 text-white'
              }`}
            >
              <span>{feedbackToast.text}</span>
              <button
                type="button"
                onClick={() => setFeedbackToast(null)}
                className="ml-4 underline opacity-80 hover:opacity-100"
              >
                Fechar
              </button>
            </div>
          )}

          {/* MAIN INTERACTIVE WEEKLY BOARD (Commercial Ergonomics) */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden print-container">
            {/* Row 1 of Board Toolbar: Week Navigation + Commercial Actions */}
            <div className="px-5 py-4 border-b border-slate-200 space-y-3 no-print">
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                {/* Week Switcher */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => shiftWeek(-1)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Anterior
                  </button>

                  <div className="px-3.5 py-1.5 text-xs font-mono tabular-nums font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg whitespace-nowrap shrink-0">
                    {schedule.days[0]?.short_date} a {schedule.days[5]?.short_date} ({schedule.week_start.slice(0, 4)})
                  </div>

                  <button
                    type="button"
                    onClick={() => shiftWeek(1)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Próxima (+1 Folga)
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>

                  <input
                    type="date"
                    value={schedule.week_start}
                    onChange={(e) => {
                      if (e.target.value) onChangeWeek(e.target.value);
                    }}
                    title="Ir para a semana de uma data específica"
                    className="px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-slate-900"
                  />
                </div>

                {/* Quick Utility Actions */}
                <div className="flex flex-wrap items-center gap-2">
                  {(!schedule.is_scheduled || schedule.scheduled_days_count < schedule.open_days_count) && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleGenerateWeek}
                      title="Comandar a geração da escala desta semana pelo ciclo automático"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {schedule.is_scheduled ? 'Completar Semana' : 'Gerar Escala da Semana'}
                    </button>
                  )}

                  {schedule.is_scheduled && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleShiftCycleStep(1)}
                      title="Avança imediatamente o dia de folga de toda a equipe (+1 dia)"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <FastForward className="w-3.5 h-3.5" />
                      Girar Ciclo
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleCopyPreviousWeek}
                    title="Copia os ajustes manuais da semana anterior para esta semana"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copiar Sem. Anterior
                  </button>

                  <button
                    type="button"
                    disabled={actionBusy || undoStack.length === 0}
                    onClick={handleUndoLast}
                    title="Desfazer o último ajuste manual"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    Desfazer {undoStack.length > 0 ? `(${undoStack.length})` : ''}
                  </button>

                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleResetWeek}
                    title="Remove todos os ajustes manuais desta semana e volta ao ciclo automático"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restaurar Ciclo
                  </button>

                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => {
                      setClearModalScope('SEMANAL');
                      setClearModalOpen(true);
                    }}
                    title="Limpar escala semanal, mensal, por período ou total"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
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
                    Imprimir
                  </button>
                </div>
              </div>

              {/* Row 2 of Board Toolbar: Sub-mode Switcher (Quadro por Setor vs Grade Clássica) + Tools + Search */}
              {schedule.is_scheduled && (
              <div className="pt-3 border-t border-slate-100 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                {/* Sub-mode Toggle + Interaction Tool Selector */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1 p-1 bg-slate-900/5 border border-slate-200 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setWeeklyDisplayMode('QUADRO_SETORES')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        weeklyDisplayMode === 'QUADRO_SETORES'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      <Columns3 className="w-3.5 h-3.5" />
                      Setores & Folgas (Arrastar)
                    </button>
                    <button
                      type="button"
                      onClick={() => setWeeklyDisplayMode('GRADE_FUNCIONARIOS')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        weeklyDisplayMode === 'GRADE_FUNCIONARIOS'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      <Table2 className="w-3.5 h-3.5" />
                      Grade por Funcionário
                    </button>
                  </div>

                  {weeklyDisplayMode === 'GRADE_FUNCIONARIOS' && (
                    <>
                      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                        <button
                          type="button"
                          onClick={() => setEditTool('DETAIL')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            editTool === 'DETAIL'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <MousePointerClick className="w-3.5 h-3.5" />
                          Detalhar
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditTool('SWAP_2_CLICKS')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            editTool === 'SWAP_2_CLICKS'
                              ? 'bg-violet-700 text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                          Trocar (2 Cliques)
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditTool('PAINT_OFF')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            editTool === 'PAINT_OFF'
                              ? 'bg-slate-900 text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Paintbrush className="w-3.5 h-3.5" />
                          Pincel Folga
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditTool('PAINT_WORK')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            editTool === 'PAINT_WORK'
                              ? 'bg-emerald-700 text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Paintbrush className="w-3.5 h-3.5" />
                          Pincel Titular
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditTool('PAINT_ASSIST')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            editTool === 'PAINT_ASSIST'
                              ? 'bg-indigo-700 text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Paintbrush className="w-3.5 h-3.5" />
                          Pincel Assistência
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditTool('PAINT_RESET')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            editTool === 'PAINT_RESET'
                              ? 'bg-amber-700 text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Voltar Ciclo
                        </button>
                      </div>

                      {editTool === 'PAINT_ASSIST' && (
                        <select
                          value={paintAssistSectorId}
                          onChange={(e) => setPaintAssistSectorId(Number(e.target.value))}
                          className="px-2.5 py-1.5 text-xs font-semibold bg-indigo-50 border border-indigo-300 text-indigo-900 rounded-lg focus:outline-none"
                        >
                          {sectors.map((s) => (
                            <option key={s.id} value={s.id}>
                              Assistência → {s.code} ({s.name})
                            </option>
                          ))}
                        </select>
                      )}
                    </>
                  )}
                </div>

                {/* Search + Sector Filter + Group By Sector */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Buscar pessoa..."
                      className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900 w-44"
                    />
                  </div>

                  <select
                    value={filterSectorId}
                    onChange={(e) =>
                      setFilterSectorId(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
                    }
                    className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900"
                  >
                    <option value="ALL">Todos os Setores ({sectors.length})</option>
                    {sectors.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>

                  {weeklyDisplayMode === 'GRADE_FUNCIONARIOS' && (
                    <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setGroupBySector(true)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                          groupBySector ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        Por Setor
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroupBySector(false)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                          !groupBySector ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        <List className="w-3.5 h-3.5" />
                        Lista
                      </button>
                    </div>
                  )}
                </div>
              </div>
              )}

              {/* Contextual Instruction Bar for Classic Grid Tool */}
              {schedule.is_scheduled && weeklyDisplayMode === 'GRADE_FUNCIONARIOS' && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 bg-slate-50 px-3 py-2 rounded-lg border border-slate-200">
                <div>
                  {editTool === 'DETAIL' &&
                    'Clique em qualquer célula da semana para escolher setor titular, assistência, folga ou restaurar ao ciclo.'}
                  {editTool === 'SWAP_2_CLICKS' &&
                    (swapFirstCell ? (
                      <span className="font-semibold text-violet-900">
                        Origem selecionada: {swapFirstCell.employee.name} em{' '}
                        {DAY_SHORT_NAMES[swapFirstCell.assignment.day_index]}. Clique agora no destino para concluir a troca.
                      </span>
                    ) : (
                      'Modo Troca em 2 Cliques ativo: clique na 1ª célula e depois na 2ª (da mesma pessoa para mudar o dia da folga, ou entre duas pessoas para permutar).'
                    ))}
                  {editTool === 'PAINT_OFF' &&
                    'Pincel Folga ativo: clique diretamente nas células para marcar Folga em 1 clique.'}
                  {editTool === 'PAINT_WORK' &&
                    'Pincel Setor Titular ativo: clique diretamente nas células para colocar no setor principal em 1 clique.'}
                  {editTool === 'PAINT_ASSIST' &&
                    `Pincel Assistência ativo: clique nas células para alocar apoio em ${
                      sectorMap.get(paintAssistSectorId)?.name || 'outro setor'
                    } em 1 clique.`}
                  {editTool === 'PAINT_RESET' &&
                    'Modo Voltar ao Ciclo ativo: clique em células com ajuste manual (*) para remover o ajuste e retomar o ciclo automático.'}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {swapFirstCell && (
                    <button
                      type="button"
                      onClick={() => setSwapFirstCell(null)}
                      className="text-violet-700 font-semibold underline"
                    >
                      Cancelar seleção
                    </button>
                  )}
                  {isAdminUnlocked ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <Unlock className="w-3 h-3" /> Edição liberada
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={onRequireAuth}
                      className="inline-flex items-center gap-1 text-amber-700 font-semibold underline"
                    >
                      <Lock className="w-3 h-3" /> Desbloquear edição
                    </button>
                  )}
                </div>
              </div>
              )}
            </div>

            {/* Empty State when Weekly Schedule has NOT been generated/commanded yet */}
            {!schedule.is_scheduled ? (
              <div className="px-6 py-12 text-center space-y-5">
                <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 mx-auto flex items-center justify-center">
                  <CalendarOff className="w-5 h-5" />
                </div>
                <div className="max-w-lg mx-auto space-y-1.5">
                  <h2 className="text-base font-bold text-slate-900">
                    Nenhuma escala gerada para {schedule.days[0]?.short_date} a {schedule.days[5]?.short_date}
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    A escala desta semana está limpa e só será montada após o seu comando. Escolha abaixo gerar pelo ciclo rotativo (Seg–Sáb) ou solicitar a montagem inteligente pela IA.
                  </p>
                </div>

                {/* Informative Holidays / Vacations preview for this week */}
                {(schedule.summary.total_holidays_in_week > 0 || schedule.summary.employees_on_vacation > 0) && (
                  <div className="max-w-lg mx-auto flex flex-wrap items-center justify-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5">
                    {schedule.days
                      .filter((d) => d.is_holiday)
                      .map((d) => (
                        <span key={d.date_str} className="text-sky-800 font-medium">
                          Feriado: {d.short_date} ({d.holiday_name})
                        </span>
                      ))}
                    {schedule.summary.employees_on_vacation > 0 && (
                      <span className="text-amber-800 font-medium">
                        {schedule.summary.employees_on_vacation} colaborador(es) de férias nesta semana
                      </span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleGenerateWeek}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {!isAdminUnlocked && <Lock className="w-3.5 h-3.5" />}
                    <Play className="w-3.5 h-3.5" />
                    Gerar Escala da Semana (Ciclo)
                  </button>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => {
                      if (!isAdminUnlocked) {
                        onRequireAuth();
                        return;
                      }
                      setShowAiPanel(true);
                      onRunAiDistribution(customAiGoal);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {!isAdminUnlocked && <Lock className="w-3.5 h-3.5" />}
                    <Sparkles className="w-3.5 h-3.5" />
                    {aiLoading ? 'Montando com IA...' : 'Montar Semana com IA'}
                  </button>
                </div>
              </div>
            ) : weeklyDisplayMode === 'QUADRO_SETORES' ? (
              <WeeklySectorMatrixDragBoard
                sectors={sectors}
                employees={employees}
                schedule={schedule}
                isAdminUnlocked={isAdminUnlocked}
                adminPassword={adminPassword}
                searchTerm={searchTerm}
                filterSectorId={filterSectorId}
                onRequireAuth={onRequireAuth}
                onRefresh={onRefresh}
                onNotify={showToast}
                onSelectDayDetail={(dIdx) => {
                  setFocusedDayIndex(dIdx);
                  setPeriodMode('POR_DIA');
                }}
              />
            ) : (
            /* Classic Weekly Schedule Table (Funcionários x Dias) */
            <div className="overflow-x-auto print-table-wrap">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-3 px-4 min-w-[230px]">Colaborador & Habilidades</th>
                    {schedule.days.map((d) => {
                      const isHi = highlightedDay === d.day_index;
                      return (
                        <th
                          key={d.day_index}
                          className={`py-3 px-2.5 min-w-[142px] transition-colors ${
                            d.is_holiday
                              ? 'bg-sky-50'
                              : isHi
                              ? 'bg-amber-50/80 border-b-2 border-slate-900'
                              : ''
                          }`}
                        >
                          <div className="flex items-baseline justify-between gap-1">
                            <span className="text-slate-900 font-bold">{DAY_SHORT_NAMES[d.day_index]}</span>
                            <span className="font-mono tabular-nums text-slate-500 font-normal">
                              {d.short_date}
                            </span>
                          </div>
                          {d.is_holiday && (
                            <div
                              className="text-[10px] font-bold text-sky-800 mt-0.5 truncate"
                              title={d.holiday_name || ''}
                            >
                              FECHADO · {d.holiday_name}
                            </div>
                          )}
                        </th>
                      );
                    })}
                    <th className="py-3 px-3 min-w-[110px] text-right">Resumo Sem.</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-200 text-xs">
                  {filteredEmployees.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-500">
                        Nenhum colaborador encontrado para os filtros selecionados.
                      </td>
                    </tr>
                  ) : (
                    employeeGroups.map((group, gIdx) => (
                      <React.Fragment key={group.sector ? group.sector.id : `list_${gIdx}`}>
                        {/* Commercial Department Header Row with Inline Daily Coverage Metrics */}
                        {group.sector && (
                          <tr className="bg-slate-100/80 border-t border-slate-300">
                            <td className="py-2.5 px-4">
                              <div className="flex items-center gap-2">
                                <span
                                  className="w-3 h-3 rounded-xs shrink-0"
                                  style={{ backgroundColor: group.sector.color_hex }}
                                />
                                <span className="font-bold text-slate-900 text-xs">{group.sector.name}</span>
                                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                                  ({group.sector.code} · Mín {group.sector.min_daily_staff}/dia)
                                </span>
                              </div>
                            </td>

                            {schedule.days.map((d) => {
                              const metric = schedule.sector_metrics.find(
                                (m) => m.sector_id === group.sector!.id && m.day_index === d.day_index
                              );
                              const isHi = highlightedDay === d.day_index;
                              return (
                                <td
                                  key={d.day_index}
                                  className={`py-2 px-2.5 font-mono tabular-nums text-[11px] ${
                                    isHi ? 'bg-amber-50/60' : ''
                                  }`}
                                >
                                  {metric?.is_holiday ? (
                                    <span className="text-sky-800 font-semibold">Feriado</span>
                                  ) : metric?.status === 'SEM_ESCALA' ? (
                                    <span className="text-slate-400 font-normal">Sem escala</span>
                                  ) : metric ? (
                                    <div className="flex items-center justify-between gap-1">
                                      <span
                                        className={`font-bold ${
                                          metric.status === 'CRITICO'
                                            ? 'text-rose-700'
                                            : metric.status === 'ATENCAO'
                                            ? 'text-amber-800'
                                            : 'text-emerald-700'
                                        }`}
                                      >
                                        {metric.effective_present}/{metric.min_required}
                                        {metric.assistants_in > 0 ? ` (+${metric.assistants_in}A)` : ''}
                                      </span>
                                      {metric.requires_signer && (
                                        <span
                                          className={`text-[10px] font-semibold ${
                                            metric.missing_signer ? 'text-rose-700' : 'text-slate-500'
                                          }`}
                                          title={
                                            metric.missing_signer
                                              ? 'Falta escrevente que assina neste dia!'
                                              : `${metric.signers_present} escrevente(s) que assina(m)`
                                          }
                                        >
                                          {metric.missing_signer ? 'Sem Assin.' : `Ass: ${metric.signers_present}`}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              );
                            })}

                            <td className="py-2 px-3 text-right text-[11px] font-mono tabular-nums text-slate-600 font-semibold">
                              {group.members.length} pess.
                            </td>
                          </tr>
                        )}

                        {/* Employee Schedule Rows */}
                        {group.members.map((emp) => {
                          const priSector = sectorMap.get(emp.primary_sector_id);
                          const partner = emp.paired_employee_id
                            ? employeeMap.get(emp.paired_employee_id)
                            : null;

                          // Per-employee weekly totals
                          let empWork = 0;
                          let empAssist = 0;
                          let empOff = 0;
                          let empVac = 0;
                          let empOverrides = 0;
                          for (const day of schedule.days) {
                            const a = assignmentMap.get(`${emp.id}_${day.day_index}`);
                            if (!a) continue;
                            if (a.is_override) empOverrides++;
                            if (a.status === 'TRABALHANDO') empWork++;
                            else if (a.status === 'ASSISTENCIA') {
                              empWork++;
                              empAssist++;
                            } else if (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA') {
                              empOff++;
                            } else if (a.status === 'FERIAS') {
                              empVac++;
                            }
                          }
                          const openDays = schedule.days.filter((d) => !d.is_holiday).length;
                          const offWarning = empVac === 0 && openDays >= 5 && (empOff === 0 || empOff >= 2);

                          return (
                            <tr key={emp.id} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-4 align-top">
                                <div className="font-semibold text-slate-900">{emp.name}</div>
                                <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-slate-600">
                                  <span
                                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                                    style={{ backgroundColor: priSector?.color_hex }}
                                  />
                                  <span className="font-semibold text-slate-800">{priSector?.code}</span>
                                  {emp.can_sign && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-indigo-700 font-semibold">Assina</span>
                                    </>
                                  )}
                                  {emp.secondary_sector_ids.length > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-slate-500">
                                        Apoio:{' '}
                                        {emp.secondary_sector_ids
                                          .map((sid, idx) => `${idx + 1}º ${sectorMap.get(sid)?.code}`)
                                          .join(' → ')}
                                      </span>
                                    </>
                                  )}
                                </div>
                                {partner && (
                                  <div className="text-[10px] text-slate-500 mt-0.5">
                                    Dupla: <strong className="text-slate-700">{partner.name.split(' ')[0]}</strong>
                                  </div>
                                )}
                              </td>

                              {schedule.days.map((day) => {
                                const assign = assignmentMap.get(`${emp.id}_${day.day_index}`);
                                const isHi = highlightedDay === day.day_index;
                                if (!assign) return <td key={day.day_index} className="py-2 px-2" />;

                                const targetSector = sectorMap.get(assign.assigned_sector_id);
                                const isHoliday = day.is_holiday || assign.status === 'FERIADO';
                                const isUnscheduled = assign.status === 'SEM_ESCALA';
                                const isOff =
                                  assign.status === 'FOLGA_CICLO' || assign.status === 'FOLGA_TROCADA';
                                const isVac = assign.status === 'FERIAS';
                                const cellKey = `${emp.id}_${day.day_index}`;
                                const isBusy = busyCellKey === cellKey;
                                const isSwapSelected =
                                  swapFirstCell?.employee.id === emp.id &&
                                  swapFirstCell?.assignment.day_index === day.day_index;

                                return (
                                  <td
                                    key={day.day_index}
                                    className={`py-2 px-2 align-top ${
                                      isHi && !isHoliday ? 'bg-amber-50/40' : ''
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleCellInteraction(assign, emp)}
                                      className={`w-full text-left p-2.5 rounded-lg border transition-all ${
                                        isBusy
                                          ? 'opacity-40 cursor-wait'
                                          : isSwapSelected
                                          ? 'ring-2 ring-violet-600 border-violet-600 bg-violet-50'
                                          : isHoliday
                                          ? 'bg-sky-50 border-sky-200 text-sky-900 cursor-default'
                                          : isUnscheduled
                                          ? 'bg-slate-50/60 border-dashed border-slate-200 text-slate-400 hover:border-slate-400 hover:text-slate-700'
                                          : isOff
                                          ? 'bg-slate-100 border-slate-300 hover:border-slate-900 text-slate-800'
                                          : isVac
                                          ? 'bg-amber-50 border-amber-300 text-amber-900 cursor-default'
                                          : assign.is_assistance
                                          ? 'hover:shadow-xs'
                                          : 'bg-white hover:bg-slate-50'
                                      }`}
                                      style={
                                        !isSwapSelected && !isHoliday && !isUnscheduled && !isOff && !isVac
                                          ? {
                                              backgroundColor: assign.is_assistance
                                                ? `${targetSector?.color_hex}15`
                                                : '#FFFFFF',
                                              borderColor: assign.is_assistance
                                                ? targetSector?.color_hex
                                                : `${targetSector?.color_hex}55`,
                                            }
                                          : undefined
                                      }
                                    >
                                      {isHoliday ? (
                                        <>
                                          <div className="font-bold text-[11px] text-sky-900">FERIADO</div>
                                          <div className="text-[10px] text-sky-700 mt-0.5 truncate">
                                            Serventia Fechada
                                          </div>
                                        </>
                                      ) : isUnscheduled ? (
                                        <>
                                          <div className="font-semibold text-[11px] text-slate-400">SEM ESCALA</div>
                                          <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                                            Clique para alocar
                                          </div>
                                        </>
                                      ) : isOff ? (
                                        <>
                                          <div className="flex items-center justify-between gap-1">
                                            <span className="font-bold text-[11px] text-slate-900">
                                              FOLGA {assign.status === 'FOLGA_TROCADA' ? '*' : ''}
                                            </span>
                                            <span className="text-[9px] text-slate-500">
                                              {assign.is_override ? 'Manual' : 'Ciclo'}
                                            </span>
                                          </div>
                                          <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                                            Próx: {DAY_SHORT_NAMES[((assign.cyclic_day_off + 1) % 6) as DayIndex]}
                                          </div>
                                          {assign.paired_together_today && partner && (
                                            <div className="text-[10px] font-semibold text-emerald-700 mt-0.5 truncate">
                                              c/ {partner.name.split(' ')[0]}
                                            </div>
                                          )}
                                        </>
                                      ) : isVac ? (
                                        <>
                                          <div className="font-bold text-[11px]">FÉRIAS</div>
                                          <div className="text-[10px] text-amber-700 mt-0.5 truncate">
                                            {assign.note}
                                          </div>
                                        </>
                                      ) : assign.is_assistance ? (
                                        <>
                                          <div
                                            className="font-bold text-[11px] flex items-center justify-between gap-1"
                                            style={{ color: targetSector?.color_hex }}
                                          >
                                            <span>ASSIST → {targetSector?.code}</span>
                                            {assign.is_override && (
                                              <span className="text-[9px] text-slate-600">*</span>
                                            )}
                                          </div>
                                          <div className="text-[11px] font-medium text-slate-900 truncate mt-0.5">
                                            {targetSector?.name}
                                          </div>
                                          <div className="text-[10px] text-slate-500 truncate">
                                            De {priSector?.code}
                                          </div>
                                        </>
                                      ) : (
                                        <>
                                          <div className="flex items-center justify-between gap-1">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              <span
                                                className="w-2.5 h-2.5 rounded-xs shrink-0"
                                                style={{ backgroundColor: targetSector?.color_hex }}
                                              />
                                              <span className="font-bold text-[11px] text-slate-900 truncate">
                                                {targetSector?.code}
                                              </span>
                                            </div>
                                            {assign.is_override && (
                                              <span className="text-[9px] font-medium text-slate-500">
                                                Manual
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-[10px] text-slate-600 mt-0.5 truncate">
                                            {targetSector?.name}
                                          </div>
                                        </>
                                      )}
                                    </button>
                                  </td>
                                );
                              })}

                              {/* Right Column: Per-Employee Weekly Summary */}
                              <td className="py-2.5 px-3 align-top text-right font-mono tabular-nums whitespace-nowrap">
                                <div className="text-[11px] font-bold text-slate-900">
                                  {empWork}T · {empOff}F
                                  {empAssist > 0 ? ` · ${empAssist}A` : ''}
                                </div>
                                {offWarning && (
                                  <div className="text-[10px] font-sans font-semibold text-amber-800 mt-0.5">
                                    {empOff === 0 ? 'Sem folga!' : `${empOff} folgas`}
                                  </div>
                                )}
                                {!offWarning && empOverrides > 0 && (
                                  <div className="text-[10px] font-sans text-slate-500 mt-0.5">
                                    {empOverrides} ajuste(s)
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    ))
                  )}

                  {/* Footer Totals Row */}
                  {filteredEmployees.length > 0 && (
                    <tr className="bg-slate-100 border-t-2 border-slate-300 font-mono tabular-nums text-xs font-bold text-slate-900">
                      <td className="py-3 px-4 font-sans">Total Presentes no Dia</td>
                      {dailyOfficeSummary.map((dSum) => (
                        <td key={dSum.day.day_index} className="py-3 px-2.5">
                          {dSum.day.is_holiday ? (
                            <span className="text-sky-800">Fechado</span>
                          ) : (
                            <span>
                              {dSum.working} trab{' '}
                              <span className="text-slate-500 font-normal">· {dSum.offCount} folga</span>
                            </span>
                          )}
                        </td>
                      ))}
                      <td className="py-3 px-3 text-right">{filteredEmployees.length} pess.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            )}
          </div>

          {/* Detail Modal for Manual Cell Allocation */}
          {selectedCell && (
            <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print">
              <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-5 shadow-xl">
                <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
                  <div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      Ajuste Manual · {DAY_SHORT_NAMES[selectedCell.assignment.day_index]} (
                      {selectedCell.assignment.date_str.split('-').reverse().join('/')})
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                      {selectedCell.employee.name}
                    </h3>
                    <p className="text-xs text-slate-600">
                      Setor Titular:{' '}
                      <strong>{sectorMap.get(selectedCell.employee.primary_sector_id)?.name}</strong>
                      {selectedCell.employee.can_sign && (
                        <span className="text-indigo-700 font-semibold"> · Assina pelo setor</span>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedCell(null)}
                    className="p-1 text-slate-400 hover:text-slate-700 rounded-md"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form onSubmit={handleSaveCellOverride} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Status e Alocação neste Dia
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCellStatus('TRABALHANDO');
                          setCellSectorId(selectedCell.employee.primary_sector_id);
                        }}
                        className={`p-2.5 rounded-lg border text-xs font-semibold text-center ${
                          cellStatus === 'TRABALHANDO'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        Setor Titular
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCellStatus('ASSISTENCIA');
                          const firstSec =
                            selectedCell.employee.secondary_sector_ids[0] ||
                            sectors.find((s) => s.id !== selectedCell.employee.primary_sector_id)?.id ||
                            1;
                          setCellSectorId(firstSec);
                        }}
                        className={`p-2.5 rounded-lg border text-xs font-semibold text-center ${
                          cellStatus === 'ASSISTENCIA'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        Assistência
                      </button>
                      <button
                        type="button"
                        onClick={() => setCellStatus('FOLGA_TROCADA')}
                        className={`p-2.5 rounded-lg border text-xs font-semibold text-center ${
                          cellStatus === 'FOLGA_TROCADA'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        Folga
                      </button>
                    </div>
                  </div>

                  {cellStatus === 'ASSISTENCIA' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Setor que Receberá a Assistência (Ordenado pela Prioridade da Pessoa)
                      </label>
                      <select
                        value={cellSectorId}
                        onChange={(e) => setCellSectorId(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                      >
                        {sectors
                          .filter((s) => s.id !== selectedCell.employee.primary_sector_id)
                          .slice()
                          .sort((a, b) => {
                            const idxA = selectedCell.employee.secondary_sector_ids.indexOf(a.id);
                            const idxB = selectedCell.employee.secondary_sector_ids.indexOf(b.id);
                            const rankA = idxA === -1 ? 999 : idxA;
                            const rankB = idxB === -1 ? 999 : idxB;
                            return rankA - rankB;
                          })
                          .map((s) => {
                            const prioIdx = selectedCell.employee.secondary_sector_ids.indexOf(s.id);
                            return (
                              <option key={s.id} value={s.id}>
                                {prioIdx !== -1 ? `${prioIdx + 1}ª Ajuda: ` : ''}
                                {s.code} — {s.name}
                                {prioIdx !== -1 ? ` (${prioIdx + 1}ª Prioridade)` : ''}
                              </option>
                            );
                          })}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Observação Operacional (Opcional)
                    </label>
                    <input
                      type="text"
                      value={cellNote}
                      onChange={(e) => setCellNote(e.target.value)}
                      placeholder="Ex: Apoio na lavratura de procurações..."
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
                    <div>
                      {selectedCell.assignment.is_override && (
                        <button
                          type="button"
                          disabled={savingCell}
                          onClick={handleClearSelectedCellOverride}
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-lg"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Voltar ao Ciclo
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedCell(null)}
                        className="px-4 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={savingCell}
                        className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                      >
                        Salvar
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            </div>
          )}
        </>
      )}

      {/* Clear Schedule Modal (Semanal, Mensal, Por Período, Total) */}
      <ClearScheduleModal
        isOpen={clearModalOpen}
        onClose={() => setClearModalOpen(false)}
        initialScope={clearModalScope}
        currentWeekStart={schedule.week_start}
        currentWeekEnd={schedule.week_end}
        adminPassword={adminPassword}
        isAdminUnlocked={isAdminUnlocked}
        onRequireAuth={onRequireAuth}
        onCleared={(msg) => {
          setUndoStack([]);
          showToast(msg, 'info');
          onRefresh();
        }}
      />
    </div>
  );
};
