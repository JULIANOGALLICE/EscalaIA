import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Sector,
  Employee,
  MonthScheduleResponse,
  DailyAssignment,
  DAY_SHORT_NAMES,
  DayIndex,
} from '../types';
import { ClearScheduleModal } from './ClearScheduleModal';
import {
  ChevronLeft,
  ChevronRight,
  Printer,
  Search,
  Layers,
  List,
  MousePointerClick,
  Paintbrush,
  RotateCcw,
  X,
  ArrowUpRight,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  Lock,
  History,
  Trash2,
  Play,
  CalendarOff,
} from 'lucide-react';

type MonthEditTool = 'DETAIL' | 'PAINT_OFF' | 'PAINT_WORK' | 'PAINT_ASSIST' | 'PAINT_RESET';

const MONTH_NAMES_LIST = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

interface MonthlyScheduleViewProps {
  cartorioName: string;
  sectors: Sector[];
  employees: Employee[];
  initialWeekStart: string;
  isAdminUnlocked: boolean;
  adminPassword: string;
  onOpenWeekInWeeklyView: (weekStart: string) => void;
  onOpenDayInDailyView?: (weekStart: string, dayIndex: DayIndex) => void;
  onRequireAuth: () => void;
  onDataChanged: () => void;
}

export const MonthlyScheduleView: React.FC<MonthlyScheduleViewProps> = ({
  cartorioName,
  sectors,
  employees,
  initialWeekStart,
  isAdminUnlocked,
  adminPassword,
  onOpenWeekInWeeklyView,
  onOpenDayInDailyView,
  onRequireAuth,
  onDataChanged,
}) => {
  const initParts = initialWeekStart.split('-').map(Number);
  const [year, setYear] = useState<number>(initParts[0] || 2026);
  const [month, setMonth] = useState<number>(initParts[1] || 11);
  const [monthData, setMonthData] = useState<MonthScheduleResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Monthly AI Builder State (Considers Previous Month)
  const [aiMonthLoading, setAiMonthLoading] = useState<boolean>(false);
  const [considerPrevMonth, setConsiderPrevMonth] = useState<boolean>(true);
  const [customMonthAiGoal, setCustomMonthAiGoal] = useState<string>(
    'Respeitar férias e feriados, dar continuidade ao histórico do mês anterior distribuindo as folgas corretamente de segunda a sábado, equilibrar assistências pela ordem de prioridade e garantir 1 escrevente que assina por setor.'
  );
  const [aiMonthReport, setAiMonthReport] = useState<any | null>(null);
  const [prevMonthSummary, setPrevMonthSummary] = useState<any | null>(null);
  const [clearModalOpen, setClearModalOpen] = useState<boolean>(false);
  const [generatingMonth, setGeneratingMonth] = useState<boolean>(false);

  // Filters & Layout
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [filterSectorId, setFilterSectorId] = useState<number | 'ALL'>('ALL');
  const [groupBySector, setGroupBySector] = useState<boolean>(true);

  // Quick-Edit Tool State
  const [editTool, setEditTool] = useState<MonthEditTool>('DETAIL');
  const [paintAssistSectorId, setPaintAssistSectorId] = useState<number>(sectors[0]?.id || 1);
  const [busyCellKey, setBusyCellKey] = useState<string | null>(null);

  // Detail Modal State
  const [selectedCell, setSelectedCell] = useState<{
    weekStart: string;
    assignment: DailyAssignment;
    employee: Employee;
  } | null>(null);
  const [modalStatus, setModalStatus] = useState<'TRABALHANDO' | 'ASSISTENCIA' | 'FOLGA_TROCADA'>('TRABALHANDO');
  const [modalSectorId, setModalSectorId] = useState<number>(1);
  const [modalNote, setModalNote] = useState<string>('');
  const [savingModal, setSavingModal] = useState<boolean>(false);

  const prevMonthMeta = useMemo(() => {
    const dt = new Date(Date.UTC(year, month - 2, 1, 12, 0, 0));
    const py = dt.getUTCFullYear();
    const pm = dt.getUTCMonth() + 1;
    return {
      year: py,
      month: pm,
      label: `${MONTH_NAMES_LIST[pm - 1]} ${py}`,
    };
  }, [year, month]);

  const currentMonthLabel = `${MONTH_NAMES_LIST[month - 1]} ${year}`;

  useEffect(() => {
    if (sectors.length > 0 && !sectors.some((s) => s.id === paintAssistSectorId)) {
      setPaintAssistSectorId(sectors[0].id);
    }
  }, [sectors, paintAssistSectorId]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const fetchMonthSchedule = useCallback(async (targetYear: number, targetMonth: number) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/schedule/month?year=${targetYear}&month=${targetMonth}`);
      if (!res.ok) throw new Error('Não foi possível carregar a escala mensal.');
      const data: MonthScheduleResponse = await res.json();
      setMonthData(data);
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao carregar mês.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMonthSchedule(year, month);
  }, [year, month, fetchMonthSchedule]);

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(year, month - 1 + delta, 1, 12, 0, 0));
    setYear(dt.getUTCFullYear());
    setMonth(dt.getUTCMonth() + 1);
  };

  const handleMonthInputChange = (val: string) => {
    const parts = val.split('-').map(Number);
    if (parts.length === 2 && parts[0] >= 2020 && parts[1] >= 1 && parts[1] <= 12) {
      setYear(parts[0]);
      setMonth(parts[1]);
    }
  };

  const handleGenerateMonth = async () => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    setGeneratingMonth(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/schedule/generate-month', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({ year, month }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao gerar escala do mês.');
      showToast(data.message || `Escala de ${currentMonthLabel} gerada com sucesso.`);
      await fetchMonthSchedule(year, month);
      onDataChanged();
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao gerar escala mensal.');
    } finally {
      setGeneratingMonth(false);
    }
  };

  const handleRunMonthlyAi = async () => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    setAiMonthLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/ai/optimize-month', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          year,
          month,
          consider_previous_month: considerPrevMonth,
          custom_goal: customMonthAiGoal,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao montar a escala mensal com IA.');
      }
      setAiMonthReport(data.ai_result || null);
      setPrevMonthSummary(data.previous_month_summary || null);
      if (data.month_schedule) {
        setMonthData(data.month_schedule);
      } else {
        await fetchMonthSchedule(year, month);
      }
      onDataChanged();
      showToast(
        `Escala de ${currentMonthLabel} montada com IA considerando a continuidade de ${prevMonthMeta.label}!`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Falha ao montar escala mensal por IA.');
    } finally {
      setAiMonthLoading(false);
    }
  };

  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s])), [sectors]);

  const filteredEmployees = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return employees.filter((e) => {
      if (!e.active) return false;
      if (filterSectorId !== 'ALL' && e.primary_sector_id !== filterSectorId) return false;
      if (q && !e.name.toLowerCase().includes(q) && !e.role.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [employees, filterSectorId, searchTerm]);

  // Fast lookup map: `${date_str}_${employee_id}` -> { assignment, weekStart }
  const assignmentByDateEmp = useMemo(() => {
    const map = new Map<string, { assignment: DailyAssignment; weekStart: string }>();
    if (!monthData) return map;
    for (const w of monthData.weeks) {
      for (const a of w.schedule.assignments) {
        map.set(`${a.date_str}_${a.employee_id}`, { assignment: a, weekStart: w.week_start });
      }
    }
    return map;
  }, [monthData]);

  // Fast lookup map: `${date_str}_${sector_id}` -> SectorDailyMetric
  const metricByDateSector = useMemo(() => {
    const map = new Map<string, MonthScheduleResponse['weeks'][0]['schedule']['sector_metrics'][0]>();
    if (!monthData) return map;
    for (const w of monthData.weeks) {
      for (const m of w.schedule.sector_metrics) {
        map.set(`${m.date_str}_${m.sector_id}`, m);
      }
    }
    return map;
  }, [monthData]);

  // Group month columns by week_start for grouped table header
  const weekColumnGroups = useMemo(() => {
    if (!monthData) return [];
    const groups: { week_start: string; week_label: string; count: number }[] = [];
    for (const d of monthData.days) {
      const last = groups[groups.length - 1];
      if (last && last.week_start === d.week_start) {
        last.count++;
      } else {
        const wkMeta = monthData.weeks.find((w) => w.week_start === d.week_start);
        groups.push({
          week_start: d.week_start,
          week_label: wkMeta?.week_label || d.week_start,
          count: 1,
        });
      }
    }
    return groups;
  }, [monthData]);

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

  const handleCellClick = async (
    dateStr: string,
    weekStart: string,
    assignment: DailyAssignment,
    emp: Employee
  ) => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    if (assignment.status === 'FERIAS' || assignment.status === 'FERIADO') return;

    if (editTool === 'DETAIL') {
      setSelectedCell({ weekStart, assignment, employee: emp });
      setModalStatus(
        assignment.status === 'FOLGA_CICLO' || assignment.status === 'FOLGA_TROCADA'
          ? 'FOLGA_TROCADA'
          : assignment.is_assistance
          ? 'ASSISTENCIA'
          : 'TRABALHANDO'
      );
      setModalSectorId(assignment.assigned_sector_id);
      setModalNote(assignment.note || '');
      return;
    }

    // Direct 1-click paint mode
    const cellKey = `${dateStr}_${emp.id}`;
    setBusyCellKey(cellKey);
    try {
      if (editTool === 'PAINT_RESET') {
        const res = await fetch('/api/schedule/clear-override', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-password': adminPassword,
          },
          body: JSON.stringify({
            week_start: weekStart,
            day_index: assignment.day_index,
            employee_id: emp.id,
          }),
        });
        if (!res.ok) throw new Error('Erro ao restaurar célula.');
        showToast(`${emp.name.split(' ')[0]} (${dateStr.slice(8, 10)}/${dateStr.slice(5, 7)}) voltou ao ciclo automático.`);
      } else {
        const status =
          editTool === 'PAINT_OFF'
            ? 'FOLGA_TROCADA'
            : editTool === 'PAINT_ASSIST' && paintAssistSectorId !== emp.primary_sector_id
            ? 'ASSISTENCIA'
            : 'TRABALHANDO';
        const targetSectorId =
          status === 'ASSISTENCIA' ? paintAssistSectorId : emp.primary_sector_id;
        const note =
          status === 'FOLGA_TROCADA'
            ? 'Folga marcada no quadro mensal'
            : status === 'ASSISTENCIA'
            ? `Assistência para ${sectorMap.get(targetSectorId)?.name || 'outro setor'} (quadro mensal)`
            : 'Atuação no setor titular (quadro mensal)';

        const res = await fetch('/api/schedule/override', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-password': adminPassword,
          },
          body: JSON.stringify({
            week_start: weekStart,
            day_index: assignment.day_index,
            employee_id: emp.id,
            status,
            assigned_sector_id: targetSectorId,
            note,
          }),
        });
        if (!res.ok) throw new Error('Erro ao salvar ajuste rápido.');
        showToast(
          `${emp.name.split(' ')[0]} em ${dateStr.slice(8, 10)}/${dateStr.slice(5, 7)}: ${
            status === 'FOLGA_TROCADA'
              ? 'Folga'
              : status === 'ASSISTENCIA'
              ? `Assistência → ${sectorMap.get(targetSectorId)?.code}`
              : sectorMap.get(emp.primary_sector_id)?.code
          }`
        );
      }

      await fetchMonthSchedule(year, month);
      onDataChanged();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setBusyCellKey(null);
    }
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCell) return;
    setSavingModal(true);
    try {
      const targetSecId =
        modalStatus === 'ASSISTENCIA'
          ? Number(modalSectorId)
          : selectedCell.employee.primary_sector_id;
      const res = await fetch('/api/schedule/override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: selectedCell.weekStart,
          day_index: selectedCell.assignment.day_index,
          employee_id: selectedCell.employee.id,
          status: modalStatus,
          assigned_sector_id: targetSecId,
          note:
            modalNote ||
            (modalStatus === 'ASSISTENCIA'
              ? `Assistência para ${sectorMap.get(targetSecId)?.name}`
              : modalStatus === 'FOLGA_TROCADA'
              ? 'Folga definida pela gestão'
              : 'Atuação no setor titular'),
        }),
      });
      if (!res.ok) throw new Error('Falha ao salvar alteração.');
      setSelectedCell(null);
      await fetchMonthSchedule(year, month);
      onDataChanged();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSavingModal(false);
    }
  };

  const handleClearModalOverride = async () => {
    if (!selectedCell) return;
    setSavingModal(true);
    try {
      await fetch('/api/schedule/clear-override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: selectedCell.weekStart,
          day_index: selectedCell.assignment.day_index,
          employee_id: selectedCell.employee.id,
        }),
      });
      setSelectedCell(null);
      await fetchMonthSchedule(year, month);
      onDataChanged();
    } finally {
      setSavingModal(false);
    }
  };

  const monthInputValue = `${year}-${String(month).padStart(2, '0')}`;

  return (
    <div className="space-y-5">
      {/* Print-Only Header for Monthly View */}
      {monthData && (
        <div className="print-only border-b-2 border-slate-900 pb-3 mb-4">
          <div className="flex items-end justify-between gap-4">
            <div>
              <div className="text-[11px] font-semibold text-slate-600">{cartorioName}</div>
              <h1 className="text-lg font-bold text-slate-900">
                Escala Mensal da Equipe — {monthData.month_label}
              </h1>
              <div className="text-xs text-slate-600 font-mono tabular-nums mt-0.5">
                {monthData.summary.open_workdays} dias úteis abertos · {monthData.summary.total_holidays} feriado(s) ·{' '}
                {filteredEmployees.length} colaboradores
              </div>
            </div>
            <div className="text-right text-[10px] text-slate-500 font-mono tabular-nums">
              Impresso em {new Date().toLocaleDateString('pt-BR')}
            </div>
          </div>
        </div>
      )}

      {/* Month Selection + AI Monthly Builder (Considering Previous Month) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Mês Anterior
            </button>

            {/* Explicit Month & Year Dropdown Selectors */}
            <select
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              aria-label="Selecionar mês"
              className="px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-900"
            >
              {MONTH_NAMES_LIST.map((mName, idx) => (
                <option key={idx + 1} value={idx + 1}>
                  {mName}
                </option>
              ))}
            </select>

            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              aria-label="Selecionar ano"
              className="px-3 py-2 text-xs font-mono tabular-nums font-bold bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-900"
            >
              {[2025, 2026, 2027, 2028].map((yVal) => (
                <option key={yVal} value={yVal}>
                  {yVal}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Próximo Mês
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            <input
              type="month"
              value={monthInputValue}
              onChange={(e) => handleMonthInputChange(e.target.value)}
              aria-label="Selecionar mês e ano no calendário"
              className="px-3 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setClearModalOpen(true)}
              title="Limpar escala mensal, semanal, por período ou total"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpar Escala
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir Mês
            </button>
          </div>
        </div>

        {/* AI Monthly Schedule Builder Bar with Previous Month Continuity */}
        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <History className="w-4 h-4 text-slate-700 shrink-0" />
              <span className="text-xs font-bold text-slate-900">
                Montagem Inteligente por IA de {currentMonthLabel}
              </span>
              <span className="text-xs text-slate-500">
                · Referência de continuidade: <strong className="text-slate-800">{prevMonthMeta.label}</strong>
              </span>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={considerPrevMonth}
                onChange={(e) => setConsiderPrevMonth(e.target.checked)}
                className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span>
                Considerar escala e histórico de <strong>{prevMonthMeta.label}</strong> (ciclo de folgas e assistências)
              </span>
            </label>
          </div>

          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <input
              type="text"
              value={customMonthAiGoal}
              onChange={(e) => setCustomMonthAiGoal(e.target.value)}
              placeholder={`Instrução para a IA montar ${currentMonthLabel} com base em ${prevMonthMeta.label}...`}
              className="flex-1 px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900"
            />
            <button
              type="button"
              disabled={generatingMonth}
              onClick={handleGenerateMonth}
              title="Gerar a escala de todo este mês pelo ciclo rotativo automático"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {!isAdminUnlocked && <Lock className="w-3.5 h-3.5" />}
              <Play className="w-3.5 h-3.5" />
              {generatingMonth ? 'Gerando Mês...' : `Gerar ${currentMonthLabel} (Ciclo)`}
            </button>
            <button
              type="button"
              disabled={aiMonthLoading}
              onClick={handleRunMonthlyAi}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {!isAdminUnlocked && <Lock className="w-3.5 h-3.5" />}
              <Sparkles className="w-4 h-4" />
              {aiMonthLoading
                ? `Analisando ${prevMonthMeta.label} e Montando ${currentMonthLabel}...`
                : `Montar ${currentMonthLabel} com IA`}
            </button>
          </div>
        </div>

        {/* Monthly AI Continuity & Optimization Report (when executed) */}
        {aiMonthReport && (
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900">
                Diagnóstico Mensal da IA ({aiMonthReport.mes_anterior_label || prevMonthMeta.label} →{' '}
                {aiMonthReport.mes_alvo_label || currentMonthLabel}) · Risco:{' '}
                <span className="font-mono">{aiMonthReport.nivel_risco_mensal || 'BAIXO'}</span>
              </div>
              <button
                type="button"
                onClick={() => setAiMonthReport(null)}
                className="text-xs text-slate-500 hover:text-slate-900 underline"
              >
                Ocultar diagnóstico
              </button>
            </div>

            <p className="text-xs text-slate-700 leading-relaxed">{aiMonthReport.resumo_executivo}</p>

            {aiMonthReport.analise_continuidade_mes_anterior && (
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-xs font-bold text-slate-900">
                  Continuidade Aplicada a partir de {aiMonthReport.mes_anterior_label || prevMonthMeta.label}
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {aiMonthReport.analise_continuidade_mes_anterior}
                </p>
                {prevMonthSummary && (
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 pt-1">
                    Histórico lido de {prevMonthSummary.month_label}: {prevMonthSummary.summary?.open_workdays ?? 0} dias úteis ·{' '}
                    {prevMonthSummary.summary?.total_assistances ?? 0} assistências registradas ·{' '}
                    {prevMonthSummary.summary?.overall_health_pct ?? 100}% de saúde operacional.
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {Array.isArray(aiMonthReport.analise_duplas_e_ferias) &&
                aiMonthReport.analise_duplas_e_ferias.length > 0 && (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                    <div className="text-xs font-bold text-slate-900">Duplas & Férias no Mês</div>
                    <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                      {aiMonthReport.analise_duplas_e_ferias.map((item: string, i: number) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

              {Array.isArray(aiMonthReport.dicas_operacionais) &&
                aiMonthReport.dicas_operacionais.length > 0 && (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                    <div className="text-xs font-bold text-slate-900">Recomendações para {currentMonthLabel}</div>
                    <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                      {aiMonthReport.dicas_operacionais.map((item: string, i: number) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
            </div>
          </div>
        )}

        {/* Consolidated Monthly KPIs (only shown when the month has scheduled days) */}
        {monthData && monthData.summary.is_scheduled && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-200">
            <div>
              <div className="text-xs text-slate-500">Saúde Operacional do Mês</div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {monthData.summary.overall_health_pct}%
              </div>
              <div className="text-[11px] text-slate-600 font-mono tabular-nums">
                {monthData.summary.open_workdays} dias abertos · {monthData.summary.total_holidays} feriado(s)
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500">Assinaturas & Déficits no Mês</div>
              <div
                className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${
                  monthData.summary.total_missing_signer_slots > 0 || monthData.summary.total_critical_slots > 0
                    ? 'text-rose-700'
                    : 'text-emerald-700'
                }`}
              >
                {monthData.summary.total_critical_slots} alerta(s)
              </div>
              <div className="text-[11px] text-slate-600">
                {monthData.summary.total_missing_signer_slots > 0
                  ? `${monthData.summary.total_missing_signer_slots} sem escrevente que assina`
                  : 'Assinaturas cobertas no mês'}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500">Assistências Intersetoriais</div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {monthData.summary.total_assistances}
              </div>
              <div className="text-[11px] text-slate-600">Apoios entre setores no mês</div>
            </div>

            <div>
              <div className="text-xs text-slate-500">Ajustes / Alocações Salvas</div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {monthData.summary.total_overrides}
              </div>
              <div className="text-[11px] text-slate-600">Alocações da IA e manuais</div>
            </div>
          </div>
        )}
      </div>

      {/* Week-by-Week Breakdown Strip inside the Month (1-Click Jump to Weekly View) */}
      {monthData && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 no-print">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Resumo das Semanas de {monthData.month_label}
              </h3>
              <p className="text-xs text-slate-500">
                Acompanhe a saúde de cada semana do mês ou clique em "Abrir Semana" para ajustar com detalhe semanal e IA.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {monthData.weeks.map((wk, idx) => {
              const hasAlert =
                wk.schedule.summary.total_critical_slots > 0 ||
                wk.schedule.summary.total_missing_signer_slots > 0;
              return (
                <div
                  key={wk.week_start}
                  className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50 flex flex-col justify-between gap-2.5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">Semana {idx + 1}</span>
                      <span
                        className={`text-xs font-mono tabular-nums font-bold ${
                          hasAlert ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {wk.schedule.summary.overall_health_pct}%
                      </span>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 mt-0.5">
                      {wk.week_label}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1.5 space-y-0.5">
                      {hasAlert ? (
                        <div className="text-rose-700 font-semibold flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>
                            {wk.schedule.summary.total_missing_signer_slots > 0
                              ? `${wk.schedule.summary.total_missing_signer_slots} s/ assinatura`
                              : `${wk.schedule.summary.total_critical_slots} déficit(s)`}
                          </span>
                        </div>
                      ) : (
                        <div className="text-emerald-700 font-medium flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          <span>Cobertura estável</span>
                        </div>
                      )}
                      <div className="font-mono tabular-nums">
                        {wk.schedule.summary.total_assistances_allocated} assist. ·{' '}
                        {wk.schedule.summary.total_holidays_in_week} feriado(s)
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenWeekInWeeklyView(wk.week_start)}
                    className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 bg-white hover:bg-slate-900 hover:text-white border border-slate-300 rounded-md transition-colors whitespace-nowrap"
                  >
                    Abrir Semana
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="bg-rose-50 border border-rose-300 text-rose-900 px-4 py-3 rounded-xl text-xs font-medium no-print">
          {errorMsg}
        </div>
      )}

      {toastMsg && (
        <div className="bg-slate-900 text-white px-4 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between no-print">
          <span>{toastMsg}</span>
          <button type="button" onClick={() => setToastMsg(null)} className="text-slate-300 hover:text-white ml-4">
            OK
          </button>
        </div>
      )}

      {/* Monthly Interactive Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden print-container">
        {/* Matrix Toolbar: Filters + 1-Click Paint Mode */}
        <div className="p-4 border-b border-slate-200 space-y-3 no-print">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            {/* Quick-Edit Tool Selector */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-600">Edição no clique:</span>
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setEditTool('DETAIL')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    editTool === 'DETAIL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MousePointerClick className="w-3.5 h-3.5" />
                  Detalhar
                </button>
                <button
                  type="button"
                  onClick={() => setEditTool('PAINT_OFF')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    editTool === 'PAINT_OFF' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Paintbrush className="w-3.5 h-3.5" />
                  Pincel Folga
                </button>
                <button
                  type="button"
                  onClick={() => setEditTool('PAINT_WORK')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    editTool === 'PAINT_WORK' ? 'bg-emerald-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Paintbrush className="w-3.5 h-3.5" />
                  Pincel Titular
                </button>
                <button
                  type="button"
                  onClick={() => setEditTool('PAINT_ASSIST')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    editTool === 'PAINT_ASSIST' ? 'bg-indigo-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Paintbrush className="w-3.5 h-3.5" />
                  Pincel Assistência
                </button>
                <button
                  type="button"
                  onClick={() => setEditTool('PAINT_RESET')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    editTool === 'PAINT_RESET' ? 'bg-amber-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Voltar ao Ciclo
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
            </div>

            {/* Search + Sector Filter + Group Toggle */}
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
                onChange={(e) => setFilterSectorId(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
                className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900"
              >
                <option value="ALL">Todos os Setores</option>
                {sectors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>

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
            </div>
          </div>

          {/* Legend Strip */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 pt-1">
            <span>Legenda das células:</span>
            <span><strong className="font-mono text-slate-900">PRO/BAL/...</strong> = Setor titular</span>
            <span aria-hidden="true">·</span>
            <span><strong className="font-mono text-indigo-700">A·SIGLA</strong> = Assistência</span>
            <span aria-hidden="true">·</span>
            <span><strong className="font-mono text-slate-700">FOL</strong> = Folga</span>
            <span aria-hidden="true">·</span>
            <span><strong className="font-mono text-amber-800">FÉR</strong> = Férias</span>
            <span aria-hidden="true">·</span>
            <span><strong className="font-mono text-sky-800">FER</strong> = Feriado (Fechado)</span>
            <span aria-hidden="true">·</span>
            <span><strong className="font-mono text-slate-900">*</strong> = Ajuste manual</span>
          </div>
        </div>

        {/* Monthly Grid Table */}
        {loading || !monthData ? (
          <div className="p-8 text-center text-xs text-slate-500">Carregando grade mensal do cartório...</div>
        ) : !monthData.summary.is_scheduled ? (
          <div className="px-6 py-12 text-center space-y-5">
            <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 mx-auto flex items-center justify-center">
              <CalendarOff className="w-5 h-5" />
            </div>
            <div className="max-w-lg mx-auto space-y-1.5">
              <h2 className="text-base font-bold text-slate-900">
                Nenhuma escala gerada para {currentMonthLabel}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                A escala mensal está limpa e só será montada após o seu comando. Seus cadastros de equipe, setores, férias e feriados ({monthData.summary.total_holidays} feriado(s) neste mês) estão prontos.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                disabled={generatingMonth}
                onClick={handleGenerateMonth}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                {!isAdminUnlocked && <Lock className="w-3.5 h-3.5" />}
                <Play className="w-3.5 h-3.5" />
                {generatingMonth ? 'Gerando...' : `Gerar Escala de ${currentMonthLabel} (Ciclo)`}
              </button>
              <button
                type="button"
                disabled={aiMonthLoading}
                onClick={handleRunMonthlyAi}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                {!isAdminUnlocked && <Lock className="w-3.5 h-3.5" />}
                <Sparkles className="w-3.5 h-3.5" />
                {aiMonthLoading ? 'Montando com IA...' : `Montar ${currentMonthLabel} com IA`}
              </button>
            </div>
          </div>
        ) : filteredEmployees.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Nenhum colaborador encontrado com os filtros atuais.
          </div>
        ) : (
          <div className="overflow-x-auto print-table-wrap">
            <table className="w-full text-left border-collapse">
              <thead>
                {/* Row 1: Week Groupings */}
                <tr className="bg-slate-100 border-b border-slate-200 text-[10px] font-bold text-slate-700">
                  <th
                    rowSpan={2}
                    className="py-2.5 px-3 min-w-[200px] sticky left-0 z-20 bg-slate-100 border-r border-slate-200 align-bottom"
                  >
                    Colaborador & Setor
                  </th>
                  {weekColumnGroups.map((wg, idx) => (
                    <th
                      key={wg.week_start}
                      colSpan={wg.count}
                      className="py-1.5 px-2 text-center border-r border-slate-300"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenWeekInWeeklyView(wg.week_start)}
                        title="Abrir esta semana na visão detalhada"
                        className="inline-flex items-center gap-1 hover:text-slate-950 underline decoration-slate-400 whitespace-nowrap"
                      >
                        Sem {idx + 1} · {wg.week_label}
                      </button>
                    </th>
                  ))}
                  <th
                    rowSpan={2}
                    className="py-2.5 px-3 min-w-[104px] text-right sticky right-0 z-20 bg-slate-100 border-l border-slate-200 align-bottom"
                  >
                    Resumo Mês
                  </th>
                </tr>

                {/* Row 2: Day Headers (Click any day to open Por Dia drag-and-drop board) */}
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-semibold text-slate-600">
                  {monthData.days.map((d, idx) => {
                    const nextDay = monthData.days[idx + 1];
                    const isWeekEndBorder = nextDay && nextDay.week_start !== d.week_start;
                    return (
                      <th
                        key={d.date_str}
                        className={`p-0.5 text-center min-w-[44px] font-mono tabular-nums ${
                          d.is_holiday ? 'bg-sky-100 text-sky-900' : ''
                        } ${isWeekEndBorder ? 'border-r-2 border-slate-300' : 'border-r border-slate-200'}`}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenDayInDailyView?.(d.week_start, d.day_index)}
                          title={
                            d.is_holiday
                              ? `Feriado: ${d.holiday_name}`
                              : `Clique para abrir ${d.short_weekday} (${d.day_of_month}/${month}) na visão Por Dia e arrastar funcionários entre setores`
                          }
                          className="w-full py-1 px-0.5 rounded hover:bg-slate-200/70 transition-colors"
                        >
                          <div className="text-[9px] font-sans font-semibold opacity-75">
                            {d.short_weekday.slice(0, 3)}
                          </div>
                          <div className="text-[11px] font-bold text-slate-900 underline decoration-slate-300">
                            {String(d.day_of_month).padStart(2, '0')}
                          </div>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200 text-xs">
                {employeeGroups.map((group, gIdx) => (
                  <React.Fragment key={group.sector ? group.sector.id : `all_${gIdx}`}>
                    {/* Sector Group Banner Row with Daily Coverage Status */}
                    {group.sector && (
                      <tr className="bg-slate-50/90 border-t border-slate-300">
                        <td className="py-2 px-3 sticky left-0 z-10 bg-slate-50 border-r border-slate-200">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: group.sector.color_hex }}
                            />
                            <span className="font-bold text-slate-900 text-xs">{group.sector.name}</span>
                            <span className="text-[10px] font-mono tabular-nums text-slate-500">
                              · Mín {group.sector.min_daily_staff}
                            </span>
                          </div>
                        </td>

                        {monthData.days.map((d, idx) => {
                          const nextDay = monthData.days[idx + 1];
                          const isWeekEndBorder = nextDay && nextDay.week_start !== d.week_start;
                          const metric = metricByDateSector.get(`${d.date_str}_${group.sector!.id}`);
                          return (
                            <td
                              key={d.date_str}
                              title={
                                metric?.is_holiday
                                  ? `Feriado: ${metric.holiday_name}`
                                  : metric
                                  ? `${group.sector!.name} (${d.day_of_month}/${month}): ${metric.effective_present}/${metric.min_required} presentes${
                                      metric.requires_signer ? ` · Assinam: ${metric.signers_present}` : ''
                                    }`
                                  : ''
                              }
                              className={`py-1.5 px-0.5 text-center font-mono tabular-nums text-[10px] font-bold ${
                                isWeekEndBorder ? 'border-r-2 border-slate-300' : 'border-r border-slate-200'
                              } ${
                                metric?.status === 'FERIADO'
                                  ? 'bg-sky-50 text-sky-800'
                                  : metric?.status === 'SEM_ESCALA'
                                  ? 'bg-slate-50 text-slate-400'
                                  : metric?.status === 'CRITICO'
                                  ? 'bg-rose-100 text-rose-800'
                                  : metric?.status === 'ATENCAO'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-emerald-50/60 text-emerald-800'
                              }`}
                            >
                              {metric?.is_holiday
                                ? 'FER'
                                : metric?.status === 'SEM_ESCALA'
                                ? '—'
                                : metric?.missing_signer
                                ? 'S/A'
                                : metric
                                ? `${metric.effective_present}`
                                : '—'}
                            </td>
                          );
                        })}

                        <td className="py-1.5 px-3 text-right text-[10px] text-slate-500 font-mono tabular-nums sticky right-0 z-10 bg-slate-50 border-l border-slate-200">
                          {group.members.length} pess.
                        </td>
                      </tr>
                    )}

                    {/* Employee Rows */}
                    {group.members.map((emp) => {
                      const priSec = sectorMap.get(emp.primary_sector_id);
                      let workDays = 0;
                      let assistDays = 0;
                      let offDays = 0;

                      for (const d of monthData.days) {
                        const entry = assignmentByDateEmp.get(`${d.date_str}_${emp.id}`);
                        if (!entry) continue;
                        const st = entry.assignment.status;
                        if (st === 'TRABALHANDO') workDays++;
                        else if (st === 'ASSISTENCIA') {
                          workDays++;
                          assistDays++;
                        } else if (st === 'FOLGA_CICLO' || st === 'FOLGA_TROCADA') offDays++;
                      }

                      return (
                        <tr key={emp.id} className="hover:bg-slate-50/70">
                          <td className="py-1.5 px-3 sticky left-0 z-10 bg-white border-r border-slate-200">
                            <div className="font-semibold text-slate-900 truncate max-w-[180px]" title={emp.name}>
                              {emp.name}
                            </div>
                            <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-500">
                              <span
                                className="w-2 h-2 rounded-xs shrink-0"
                                style={{ backgroundColor: priSec?.color_hex }}
                              />
                              <span className="font-semibold text-slate-700">{priSec?.code}</span>
                              {emp.can_sign && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-indigo-700 font-semibold">Assina</span>
                                </>
                              )}
                              {emp.secondary_sector_ids.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    className="truncate max-w-[110px]"
                                    title={emp.secondary_sector_ids
                                      .map((sid, idx) => `${idx + 1}º ${sectorMap.get(sid)?.name}`)
                                      .join(' → ')}
                                  >
                                    {emp.secondary_sector_ids
                                      .map((sid, idx) => `${idx + 1}º${sectorMap.get(sid)?.code}`)
                                      .join(' ')}
                                  </span>
                                </>
                              )}
                            </div>
                          </td>

                          {monthData.days.map((d, idx) => {
                            const nextDay = monthData.days[idx + 1];
                            const isWeekEndBorder = nextDay && nextDay.week_start !== d.week_start;
                            const entry = assignmentByDateEmp.get(`${d.date_str}_${emp.id}`);
                            const assign = entry?.assignment;
                            const targetSec = assign ? sectorMap.get(assign.assigned_sector_id) : undefined;
                            const cellKey = `${d.date_str}_${emp.id}`;
                            const isBusy = busyCellKey === cellKey;

                            if (!assign || !entry) {
                              return (
                                <td
                                  key={d.date_str}
                                  className={`p-0.5 ${isWeekEndBorder ? 'border-r-2 border-slate-300' : 'border-r border-slate-100'}`}
                                />
                              );
                            }

                            const isHol = d.is_holiday || assign.status === 'FERIADO';
                            const isUnsched = assign.status === 'SEM_ESCALA';
                            const isVac = assign.status === 'FERIAS';
                            const isOff = assign.status === 'FOLGA_CICLO' || assign.status === 'FOLGA_TROCADA';
                            const isAssist = assign.is_assistance;

                            let codeLabel = targetSec?.code || 'TRB';
                            if (isHol) codeLabel = 'FER';
                            else if (isUnsched) codeLabel = '—';
                            else if (isVac) codeLabel = 'FÉR';
                            else if (isOff) codeLabel = 'FOL';
                            else if (isAssist) codeLabel = `A·${targetSec?.code?.slice(0, 2) || ''}`;

                            return (
                              <td
                                key={d.date_str}
                                className={`p-0.5 text-center ${
                                  isWeekEndBorder ? 'border-r-2 border-slate-300' : 'border-r border-slate-100'
                                }`}
                              >
                                <button
                                  type="button"
                                  disabled={isHol || isVac || isBusy}
                                  onClick={() => handleCellClick(d.date_str, entry.weekStart, assign, emp)}
                                  title={
                                    isHol
                                      ? `${d.day_of_month}/${month}: Feriado (${d.holiday_name})`
                                      : isUnsched
                                      ? `${d.day_of_month}/${month}: Sem escala gerada (clique para alocar)`
                                      : `${emp.name} — ${DAY_SHORT_NAMES[d.day_index]} (${d.day_of_month}/${month}): ${
                                          isVac
                                            ? 'Em Férias'
                                            : isOff
                                            ? 'Folga'
                                            : isAssist
                                            ? `Assistência em ${targetSec?.name}`
                                            : targetSec?.name
                                        }${assign.is_override ? ' [Ajuste manual]' : ''}`
                                  }
                                  className={`w-full h-8 rounded text-[10px] font-mono tabular-nums font-bold transition-all flex items-center justify-center ${
                                    isBusy
                                      ? 'opacity-40 cursor-wait'
                                      : isHol
                                      ? 'bg-sky-50 text-sky-800 border border-sky-200 cursor-default'
                                      : isUnsched
                                      ? 'bg-slate-50 text-slate-400 border border-dashed border-slate-200 hover:border-slate-400'
                                      : isVac
                                      ? 'bg-amber-50 text-amber-900 border border-amber-300 cursor-default'
                                      : isOff
                                      ? 'bg-slate-200/80 text-slate-800 border border-slate-300 hover:border-slate-900'
                                      : isAssist
                                      ? 'border-2 hover:brightness-95'
                                      : 'bg-white border hover:bg-slate-50'
                                  }`}
                                  style={
                                    !isHol && !isUnsched && !isVac && !isOff
                                      ? {
                                          backgroundColor: isAssist ? `${targetSec?.color_hex}20` : '#FFFFFF',
                                          borderColor: isAssist ? targetSec?.color_hex : `${targetSec?.color_hex}55`,
                                          color: isAssist ? targetSec?.color_hex : '#0F172A',
                                        }
                                      : undefined
                                  }
                                >
                                  <span>{codeLabel}</span>
                                  {assign.is_override && !isHol && !isVac && !isUnsched && (
                                    <span className="text-[9px] ml-0.5 text-slate-900">*</span>
                                  )}
                                </button>
                              </td>
                            );
                          })}

                          {/* Right Sticky Monthly Summary per Employee */}
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums text-[11px] sticky right-0 z-10 bg-white border-l border-slate-200 whitespace-nowrap">
                            <span className="font-bold text-slate-900">{workDays}T</span>
                            <span className="text-slate-400"> · </span>
                            <span className="text-slate-600">{offDays}F</span>
                            {assistDays > 0 && (
                              <>
                                <span className="text-slate-400"> · </span>
                                <span className="text-indigo-700 font-semibold">{assistDays}A</span>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                ))}

                {/* Bottom Total Daily Coverage Row */}
                <tr className="bg-slate-100 border-t-2 border-slate-300 font-mono tabular-nums text-[10px] font-bold text-slate-800">
                  <td className="py-2 px-3 sticky left-0 z-10 bg-slate-100 border-r border-slate-200 font-sans text-xs">
                    Presentes no Cartório
                  </td>
                  {monthData.days.map((d, idx) => {
                    const nextDay = monthData.days[idx + 1];
                    const isWeekEndBorder = nextDay && nextDay.week_start !== d.week_start;
                    if (d.is_holiday) {
                      return (
                        <td
                          key={d.date_str}
                          className={`py-2 px-1 text-center text-sky-800 bg-sky-50 ${
                            isWeekEndBorder ? 'border-r-2 border-slate-300' : 'border-r border-slate-200'
                          }`}
                        >
                          0
                        </td>
                      );
                    }
                    let present = 0;
                    for (const emp of filteredEmployees) {
                      const entry = assignmentByDateEmp.get(`${d.date_str}_${emp.id}`);
                      if (
                        entry &&
                        (entry.assignment.status === 'TRABALHANDO' || entry.assignment.status === 'ASSISTENCIA')
                      ) {
                        present++;
                      }
                    }
                    return (
                      <td
                        key={d.date_str}
                        className={`py-2 px-1 text-center ${
                          isWeekEndBorder ? 'border-r-2 border-slate-300' : 'border-r border-slate-200'
                        }`}
                      >
                        {present}
                      </td>
                    );
                  })}
                  <td className="py-2 px-3 text-right sticky right-0 z-10 bg-slate-100 border-l border-slate-200">
                    {filteredEmployees.length} eq.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Cell Detail Modal inside Monthly View */}
      {selectedCell && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-5 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  Ajuste Manual (Escala Mensal) · {DAY_SHORT_NAMES[selectedCell.assignment.day_index]} (
                  {selectedCell.assignment.date_str.split('-').reverse().join('/')})
                </div>
                <h3 className="text-lg font-bold text-slate-900 mt-0.5">{selectedCell.employee.name}</h3>
                <p className="text-xs text-slate-600">
                  Setor Titular: <strong>{sectorMap.get(selectedCell.employee.primary_sector_id)?.name}</strong>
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

            <form onSubmit={handleSaveModal} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Definir Alocação neste Dia
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setModalStatus('TRABALHANDO');
                      setModalSectorId(selectedCell.employee.primary_sector_id);
                    }}
                    className={`p-2.5 rounded-lg border text-xs font-semibold text-center ${
                      modalStatus === 'TRABALHANDO'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    Setor Titular
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModalStatus('ASSISTENCIA');
                      const firstSec =
                        selectedCell.employee.secondary_sector_ids[0] ||
                        sectors.find((s) => s.id !== selectedCell.employee.primary_sector_id)?.id ||
                        1;
                      setModalSectorId(firstSec);
                    }}
                    className={`p-2.5 rounded-lg border text-xs font-semibold text-center ${
                      modalStatus === 'ASSISTENCIA'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    Assistência
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalStatus('FOLGA_TROCADA')}
                    className={`p-2.5 rounded-lg border text-xs font-semibold text-center ${
                      modalStatus === 'FOLGA_TROCADA'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    Folga
                  </button>
                </div>
              </div>

              {modalStatus === 'ASSISTENCIA' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Setor que Receberá a Assistência (Ordenado pela Prioridade da Pessoa)
                  </label>
                  <select
                    value={modalSectorId}
                    onChange={(e) => setModalSectorId(Number(e.target.value))}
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
                  Observação (Opcional)
                </label>
                <input
                  type="text"
                  value={modalNote}
                  onChange={(e) => setModalNote(e.target.value)}
                  placeholder="Ex: Folga ajustada manualmente..."
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
                <div>
                  {selectedCell.assignment.is_override && (
                    <button
                      type="button"
                      disabled={savingModal}
                      onClick={handleClearModalOverride}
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
                    disabled={savingModal}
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

      {/* Clear Schedule Modal (pre-selected to MENSAL for active month/year) */}
      <ClearScheduleModal
        isOpen={clearModalOpen}
        onClose={() => setClearModalOpen(false)}
        initialScope="MENSAL"
        currentWeekStart={initialWeekStart}
        currentYear={year}
        currentMonth={month}
        adminPassword={adminPassword}
        isAdminUnlocked={isAdminUnlocked}
        onRequireAuth={onRequireAuth}
        onCleared={(msg) => {
          showToast(msg);
          fetchMonthSchedule(year, month);
          onDataChanged();
        }}
      />
    </div>
  );
};
