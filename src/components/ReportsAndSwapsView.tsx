import React, { useState, useEffect, useMemo } from 'react';
import {
  Sector,
  Employee,
  WeekScheduleResponse,
  SwapCandidate,
  SwapLog,
  DAY_SHORT_NAMES,
  DayIndex,
} from '../types';
import {
  ArrowRightLeft,
  Download,
  Printer,
  CheckCircle2,
  AlertTriangle,
  Lock,
  FileSpreadsheet,
} from 'lucide-react';

interface ReportsAndSwapsViewProps {
  sectors: Sector[];
  employees: Employee[];
  schedule: WeekScheduleResponse;
  swapLogs: SwapLog[];
  isAdminUnlocked: boolean;
  adminPassword: string;
  onRequireAuth: () => void;
  onRefresh: () => void;
}

export const ReportsAndSwapsView: React.FC<ReportsAndSwapsViewProps> = ({
  sectors,
  employees,
  schedule,
  swapLogs,
  isAdminUnlocked,
  adminPassword,
  onRequireAuth,
  onRefresh,
}) => {
  const [requesterId, setRequesterId] = useState<number>(employees[0]?.id || 1);
  const [desiredDayOff, setDesiredDayOff] = useState<number | 'ANY'>('ANY');
  const [swapReason, setSwapReason] = useState<string>('Compromisso médico / pessoal');
  const [candidates, setCandidates] = useState<SwapCandidate[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [executingSwap, setExecutingSwap] = useState(false);
  const [swapFeedback, setSwapFeedback] = useState<string | null>(null);

  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s])), [sectors]);

  useEffect(() => {
    let active = true;
    const fetchCandidates = async () => {
      setLoadingCandidates(true);
      try {
        const params = new URLSearchParams({
          week_start: schedule.week_start,
          employee_id: String(requesterId),
        });
        if (desiredDayOff !== 'ANY') {
          params.set('desired_day_off', String(desiredDayOff));
        }
        const res = await fetch(`/api/schedule/swap-candidates?${params.toString()}`);
        const data = await res.json();
        if (active && data.candidates) {
          setCandidates(data.candidates);
        }
      } catch (e) {
        console.error(e);
      } finally {
        if (active) setLoadingCandidates(false);
      }
    };
    fetchCandidates();
    return () => {
      active = false;
    };
  }, [schedule.week_start, requesterId, desiredDayOff]);

  const handleExecuteSwap = async (candidate: SwapCandidate) => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    setExecutingSwap(true);
    try {
      const res = await fetch('/api/schedule/execute-swap', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: schedule.week_start,
          requester_id: requesterId,
          target_id: candidate.target_employee_id,
          reason: swapReason,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao executar permuta');
      setSwapFeedback(
        `Troca automática concluída com sucesso entre os colaboradores! (${data.impact_analysis})`
      );
      onRefresh();
    } catch (err: any) {
      setSwapFeedback(err.message);
    } finally {
      setExecutingSwap(false);
    }
  };

  const handleExportCSV = () => {
    const headers = [
      'Setor',
      'Sigla',
      'Dia da Semana',
      'Data',
      'Efetivo Presente Total',
      'Titulares Presentes',
      'Assistentes Recebidos',
      'Mínimo Exigido',
      'Ideal',
      'Exige Assinatura',
      'Escreventes que Assinam Presentes',
      'Em Folga',
      'Em Férias',
      'Status Operacional',
    ];
    const rows = schedule.sector_metrics.map((m) => {
      const sec = sectorMap.get(m.sector_id);
      return [
        `"${m.sector_name}"`,
        sec?.code || '',
        DAY_SHORT_NAMES[m.day_index],
        m.date_str,
        m.effective_present,
        m.primary_present,
        m.assistants_in,
        m.min_required,
        m.ideal_required,
        m.requires_signer ? 'Sim' : 'Não',
        m.signers_present,
        m.on_day_off,
        m.on_vacation,
        m.is_holiday ? `FERIADO (${m.holiday_name || 'Fechado'})` : m.missing_signer ? 'SEM_ASSINATURA' : m.status,
      ].join(',');
    });

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `relatorio_disponibilidade_cartorio_${schedule.week_start}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-8">
      {swapFeedback && (
        <div className="bg-slate-900 text-white px-5 py-3.5 rounded-xl flex items-center justify-between text-xs font-medium">
          <span>{swapFeedback}</span>
          <button onClick={() => setSwapFeedback(null)} className="text-slate-300 hover:text-white underline">
            Fechar
          </button>
        </div>
      )}

      {/* Section 1: Weekly Sector Availability & Impact Report */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Relatório Semanal de Disponibilidade Operacional</span>
              <span aria-hidden="true">·</span>
              <span>Semana {schedule.days[0]?.short_date} a {schedule.days[5]?.short_date}</span>
            </div>
            <h2 className="text-lg font-bold text-slate-900 mt-1">
              Matriz de Lotação, Assistências Recebidas e Impacto por Setor
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Acompanhe quantos colaboradores estão disponíveis por setor a cada dia (Titulares + Assistentes alocados) frente ao mínimo exigido.
            </p>
          </div>

          <div className="flex items-center gap-3 no-print">
            <button
              onClick={handleExportCSV}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              Exportar Planilha CSV
            </button>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              Imprimir Relatório
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-3 px-4 min-w-[210px]">Setor do Cartório</th>
                <th className="py-3 px-3 text-right">Meta Diária</th>
                {schedule.days.map((d) => (
                  <th key={d.day_index} className="py-3 px-3 min-w-[130px]">
                    <div className="text-slate-900 font-bold">{DAY_SHORT_NAMES[d.day_index]}</div>
                    <div className="font-mono tabular-nums text-slate-500 font-normal">{d.short_date}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {sectors.map((sec) => {
                const metricsForSector = schedule.sector_metrics.filter((m) => m.sector_id === sec.id);
                return (
                  <tr key={sec.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-3 h-3 rounded-xs shrink-0"
                          style={{ backgroundColor: sec.color_hex }}
                        />
                        <span className="font-bold text-slate-900">{sec.code}</span>
                        <span className="font-medium text-slate-800">{sec.name}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      <div>Mín: {sec.min_daily_staff}</div>
                      <div className="text-[11px] text-slate-400">Ideal: {sec.ideal_daily_staff}</div>
                    </td>

                    {schedule.days.map((day) => {
                      const m = metricsForSector.find((x) => x.day_index === day.day_index);
                      if (!m) return <td key={day.day_index} className="py-3 px-3" />;

                      const isHol = m.is_holiday || m.status === 'FERIADO';
                      const isCrit = !isHol && m.status === 'CRITICO';
                      const isWarn = !isHol && m.status === 'ATENCAO';

                      return (
                        <td key={day.day_index} className="py-2.5 px-2.5 align-top">
                          {isHol ? (
                            <div className="p-2.5 rounded-lg border bg-sky-50 border-sky-200 text-sky-900">
                              <div className="text-xs font-bold">FERIADO</div>
                              <div className="text-[10px] text-sky-800 mt-0.5 truncate" title={m.holiday_name || ''}>
                                {m.holiday_name || 'Serventia Fechada'}
                              </div>
                              <div className="text-[10px] text-sky-700 mt-0.5">Sem expediente</div>
                            </div>
                          ) : (
                          <div
                            className={`p-2.5 rounded-lg border ${
                              isCrit
                                ? 'bg-rose-50 border-rose-300 text-rose-950'
                                : isWarn
                                ? 'bg-amber-50/70 border-amber-300 text-amber-950'
                                : 'bg-emerald-50/50 border-emerald-200 text-slate-900'
                            }`}
                          >
                            <div className="flex items-center justify-between font-mono tabular-nums">
                              <span className="text-sm font-bold">
                                {m.effective_present}/{m.min_required}
                              </span>
                              <span
                                className={`text-[10px] font-sans font-semibold ${
                                  isCrit ? 'text-rose-700' : isWarn ? 'text-amber-700' : 'text-emerald-700'
                                }`}
                              >
                                {m.missing_signer ? 'Sem Assin.' : isCrit ? 'Déficit' : isWarn ? 'Mínimo' : 'Ideal'}
                              </span>
                            </div>

                            <div className="text-[11px] text-slate-600 mt-1 space-y-0.5 tabular-nums">
                              <div>
                                {m.primary_present} tit.
                                {m.assistants_in > 0 && (
                                  <strong className="text-indigo-700"> +{m.assistants_in} assist.</strong>
                                )}
                              </div>
                              {m.requires_signer && (
                                <div className={`text-[10px] font-semibold ${m.missing_signer ? 'text-rose-700' : 'text-indigo-700'}`}>
                                  Assinam: {m.signers_present}
                                </div>
                              )}
                              <div className="text-[10px] text-slate-500">
                                {m.on_day_off} folga · {m.on_vacation} férias
                              </div>
                            </div>
                          </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 2: Automatic Shift / Day-Off Swap Engine */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Motor Automático de Permutas</span>
              <span aria-hidden="true">·</span>
              <span>Análise de Competência e Impacto Zero</span>
            </div>
            <h2 className="text-lg font-bold text-slate-900 mt-1">
              Realizar Trocas de Turno / Folga Automáticas
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Selecione o colaborador que precisa trocar sua folga nesta semana. O sistema busca automaticamente colegas do mesmo setor ou com polivalência intersetorial compatível para efetuar a troca sem prejudicar o atendimento.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Colaborador Solicitante
              </label>
              <select
                value={requesterId}
                onChange={(e) => setRequesterId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
              >
                {employees
                  .filter((e) => e.active)
                  .map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({sectorMap.get(emp.primary_sector_id)?.code})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Dia Desejado para Folgar
              </label>
              <select
                value={desiredDayOff}
                onChange={(e) => setDesiredDayOff(e.target.value === 'ANY' ? 'ANY' : Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
              >
                <option value="ANY">Qualquer dia disponível</option>
                {([0, 1, 2, 3, 4, 5] as DayIndex[]).map((d) => (
                  <option key={d} value={d}>
                    {DAY_SHORT_NAMES[d]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Motivo da Permuta
              </label>
              <input
                type="text"
                value={swapReason}
                onChange={(e) => setSwapReason(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-bold text-slate-800">
              Candidatos Compatíveis Encontrados ({candidates.length})
            </div>

            {loadingCandidates ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Calculando compatibilidade setorial...
              </div>
            ) : candidates.length === 0 ? (
              <div className="p-6 rounded-lg bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
                Nenhum candidato disponível para o filtro selecionado nesta semana.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {candidates.map((cand) => (
                  <div
                    key={cand.target_employee_id}
                    className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-slate-900">{cand.target_employee_name}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600">{cand.target_sector_name}</span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono tabular-nums font-semibold text-emerald-700">
                          {cand.compatibility_score}% compatível
                        </span>
                      </div>
                      <div className="text-xs text-slate-700">
                        Recebe folga na <strong>{DAY_SHORT_NAMES[cand.target_current_day_off]}</strong> e cede folga da{' '}
                        <strong>{DAY_SHORT_NAMES[cand.requester_current_day_off]}</strong>
                      </div>
                      <div className="text-[11px] text-slate-500">{cand.reason}</div>
                    </div>

                    <button
                      onClick={() => handleExecuteSwap(cand)}
                      disabled={executingSwap}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {!isAdminUnlocked && <Lock className="w-3.5 h-3.5" />}
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      Efetivar Troca Automática
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Swap Audit Logs (5 cols) */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Histórico Auditável</span>
              <span aria-hidden="true">·</span>
              <span>Registro de Permutas do Cartório</span>
            </div>
            <h2 className="text-lg font-bold text-slate-900 mt-1">
              Últimas Trocas de Turno Realizadas
            </h2>
          </div>

          {swapLogs.length === 0 ? (
            <div className="p-8 rounded-lg bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
              Nenhuma permuta registrada até o momento. Utilize o motor ao lado para efetivar trocas automáticas com cobertura cruzada.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
              {swapLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">
                      {log.requester_name} ⇄ {log.target_name}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-400">
                      Semana {log.week_start}
                    </span>
                  </div>
                  <div className="text-slate-700">
                    Inversão: {DAY_SHORT_NAMES[log.requester_old_day]} por {DAY_SHORT_NAMES[log.target_old_day]}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {log.reason} · {log.impact_analysis}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
