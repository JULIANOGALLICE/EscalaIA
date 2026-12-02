import React, { useState, useEffect } from 'react';
import {
  X,
  Trash2,
  Calendar,
  CalendarRange,
  CalendarDays,
  AlertTriangle,
  Lock,
  ShieldCheck,
} from 'lucide-react';

export type ClearScheduleScope = 'SEMANAL' | 'MENSAL' | 'PERIODO' | 'TOTAL';

const MONTH_NAMES = [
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

interface ClearScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialScope: ClearScheduleScope;
  currentWeekStart: string;
  currentWeekEnd?: string;
  currentYear?: number;
  currentMonth?: number; // 1..12
  adminPassword: string;
  isAdminUnlocked: boolean;
  onRequireAuth: () => void;
  onCleared: (message: string) => void;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

export const ClearScheduleModal: React.FC<ClearScheduleModalProps> = ({
  isOpen,
  onClose,
  initialScope,
  currentWeekStart,
  currentWeekEnd,
  currentYear,
  currentMonth,
  adminPassword,
  isAdminUnlocked,
  onRequireAuth,
  onCleared,
}) => {
  const fallbackParts = currentWeekStart.split('-').map(Number);
  const defaultYear = currentYear || fallbackParts[0] || new Date().getFullYear();
  const defaultMonth = currentMonth || fallbackParts[1] || new Date().getMonth() + 1;

  const [scope, setScope] = useState<ClearScheduleScope>(initialScope);
  const [weekDate, setWeekDate] = useState<string>(currentWeekStart);
  const [year, setYear] = useState<number>(defaultYear);
  const [month, setMonth] = useState<number>(defaultMonth);
  const [startDate, setStartDate] = useState<string>(currentWeekStart);
  const [endDate, setEndDate] = useState<string>(currentWeekEnd || addDaysIso(currentWeekStart, 5));
  const [resetCycleAndSwaps, setResetCycleAndSwaps] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setScope(initialScope);
      setWeekDate(currentWeekStart);
      setYear(currentYear || fallbackParts[0] || new Date().getFullYear());
      setMonth(currentMonth || fallbackParts[1] || new Date().getMonth() + 1);
      setStartDate(currentWeekStart);
      setEndDate(currentWeekEnd || addDaysIso(currentWeekStart, 5));
      setResetCycleAndSwaps(false);
      setErrorMsg(null);
    }
  }, [isOpen, initialScope, currentWeekStart, currentWeekEnd, currentYear, currentMonth]);

  if (!isOpen) return null;

  const handleConfirmClear = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }

    if (scope === 'PERIODO' && startDate > endDate) {
      setErrorMsg('A data inicial deve ser anterior ou igual à data final.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, any> = { scope };
      if (scope === 'SEMANAL') {
        payload.week_start = weekDate;
      } else if (scope === 'MENSAL') {
        payload.year = year;
        payload.month = month;
      } else if (scope === 'PERIODO') {
        payload.start_date = startDate;
        payload.end_date = endDate;
      } else if (scope === 'TOTAL') {
        payload.reset_cycle_and_swaps = resetCycleAndSwaps;
      }

      const res = await fetch('/api/schedule/clear', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Não foi possível limpar a escala.');
      }
      onCleared(data.message || 'Escala limpa com sucesso.');
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao limpar escala.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 no-print">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl max-w-lg w-full overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-700 shrink-0">
              <Trash2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Limpar Escala</h3>
              <p className="text-xs text-slate-500">
                Escolha o período que deseja limpar (ajustes manuais e da IA)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors"
            aria-label="Fechar modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirmClear} className="p-5 space-y-4">
          {/* Scope Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              Abrangência da limpeza
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { id: 'SEMANAL', label: 'Semanal', icon: Calendar },
                  { id: 'MENSAL', label: 'Mensal', icon: CalendarRange },
                  { id: 'PERIODO', label: 'Por Período', icon: CalendarDays },
                  { id: 'TOTAL', label: 'Total', icon: Trash2 },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = scope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setScope(opt.id);
                      setErrorMsg(null);
                    }}
                    className={`flex flex-col items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                      active
                        ? opt.id === 'TOTAL'
                          ? 'bg-rose-700 text-white border-rose-700'
                          : 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scope-Specific Controls */}
          {scope === 'SEMANAL' && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                Semana de referência (qualquer data da semana)
              </label>
              <input
                type="date"
                value={weekDate}
                onChange={(e) => setWeekDate(e.target.value)}
                required
                className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-900"
              />
              <p className="text-[11px] text-slate-500">
                Apaga completamente a escala da semana selecionada (Segunda a Sábado). Ela ficará em branco e só voltará a aparecer quando você comandar a geração semanal ou mensal.
              </p>
            </div>
          )}

          {scope === 'MENSAL' && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
              <label className="block text-xs font-semibold text-slate-700">
                Selecione o mês e o ano
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={month}
                  onChange={(e) => setMonth(Number(e.target.value))}
                  className="px-3 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-900"
                >
                  {MONTH_NAMES.map((name, idx) => (
                    <option key={name} value={idx + 1}>
                      {name}
                    </option>
                  ))}
                </select>
                <select
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  className="px-3 py-2 text-xs font-mono tabular-nums font-semibold bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-900"
                >
                  {[2025, 2026, 2027, 2028].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-[11px] text-slate-500">
                Limpa completamente a escala de{' '}
                <strong className="text-slate-800">
                  {MONTH_NAMES[month - 1]} de {year}
                </strong>
                . O mês ficará em branco até que você comande uma nova geração, preservando meses vizinhos.
              </p>
            </div>
          )}

          {scope === 'PERIODO' && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Data Inicial
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Data Final
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Limpa completamente os dias entre a data inicial e final informadas, deixando-os sem escala até nova geração.
              </p>
            </div>
          )}

          {scope === 'TOTAL' && (
            <div className="bg-rose-50 border border-rose-200 rounded-lg p-3.5 space-y-3">
              <div className="flex items-start gap-2 text-rose-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
                <div className="text-xs leading-relaxed">
                  <strong>Limpeza Total da Escala:</strong> Zera todas as escalas geradas, ajustes manuais e da IA em <strong>todas as semanas e meses</strong>. Nenhuma escala voltará a aparecer até você comandar a geração semanal ou mensal.
                </div>
              </div>

              <label className="flex items-start gap-2 text-xs text-rose-950 cursor-pointer select-none pt-2 border-t border-rose-200/80">
                <input
                  type="checkbox"
                  checked={resetCycleAndSwaps}
                  onChange={(e) => setResetCycleAndSwaps(e.target.checked)}
                  className="mt-0.5 rounded border-rose-300 text-rose-700 focus:ring-rose-700"
                />
                <span>
                  Também zerar o histórico de trocas de folga e retornar o giro do ciclo para a posição inicial (0)
                </span>
              </label>
            </div>
          )}

          {/* Safety Reassurance */}
          <div className="flex items-start gap-2 text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <span>
              <strong>Cadastros preservados:</strong> Pessoas cadastradas, setores, férias agendadas e feriados do cartório <strong>nunca</strong> são apagados por esta ação.
            </span>
          </div>

          {!isAdminUnlocked && (
            <div className="flex items-center justify-between gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5">
              <div className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Desbloqueie o modo administrativo para confirmar a limpeza.</span>
              </div>
              <button
                type="button"
                onClick={onRequireAuth}
                className="px-2.5 py-1 text-xs font-semibold bg-amber-900 text-white rounded-md hover:bg-amber-800 whitespace-nowrap shrink-0"
              >
                Desbloquear
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {errorMsg}
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {submitting
                ? 'Limpando...'
                : scope === 'SEMANAL'
                  ? 'Limpar Semana'
                  : scope === 'MENSAL'
                    ? `Limpar ${MONTH_NAMES[month - 1]}/${year}`
                    : scope === 'PERIODO'
                      ? 'Limpar Período'
                      : 'Confirmar Limpeza Total'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
