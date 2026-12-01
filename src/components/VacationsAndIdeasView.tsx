import React, { useState, useMemo } from 'react';
import {
  Sector,
  Employee,
  Vacation,
  Holiday,
  WeekScheduleResponse,
  DAY_SHORT_NAMES,
  DayIndex,
} from '../types';
import {
  Users,
  Plus,
  Trash2,
  Lock,
  CalendarOff,
} from 'lucide-react';

interface VacationsAndIdeasViewProps {
  sectors: Sector[];
  employees: Employee[];
  vacations: Vacation[];
  holidays: Holiday[];
  schedule: WeekScheduleResponse;
  isAdminUnlocked: boolean;
  adminPassword: string;
  onRequireAuth: () => void;
  onRefresh: () => void;
}

export const VacationsAndIdeasView: React.FC<VacationsAndIdeasViewProps> = ({
  sectors,
  employees,
  vacations,
  holidays,
  isAdminUnlocked,
  adminPassword,
  onRequireAuth,
  onRefresh,
}) => {
  // Vacation Form State
  const [vacEmpId, setVacEmpId] = useState<number>(employees[0]?.id || 1);
  const [vacStart, setVacStart] = useState<string>('2026-12-07');
  const [vacEnd, setVacEnd] = useState<string>('2026-12-21');
  const [vacType, setVacType] = useState<'FERIAS_REGULAMENTARES' | 'LICENCA_MEDICA' | 'ABONO_COMPENSATORIO'>('FERIAS_REGULAMENTARES');
  const [vacStatus, setVacStatus] = useState<'APROVADA' | 'PLANEJADA' | 'EM_ANDAMENTO'>('PLANEJADA');
  const [vacSubId, setVacSubId] = useState<number | ''>('');
  const [vacNotes, setVacNotes] = useState<string>('');
  const [submittingVac, setSubmittingVac] = useState(false);

  // Paired Day-Off Form State
  const [pairEmp1, setPairEmp1] = useState<number>(employees[0]?.id || 1);
  const [pairEmp2, setPairEmp2] = useState<number>(employees[4]?.id || 5);
  const [pairReason, setPairReason] = useState<string>('Cônjuges / Carona Compartilhada');
  const [pairMode, setPairMode] = useState<'PREFERENCIAL' | 'ESTRITO'>('PREFERENCIAL');
  const [pairDayOff, setPairDayOff] = useState<DayIndex>(0);
  const [submittingPair, setSubmittingPair] = useState(false);

  // Holiday Form State
  const [holDate, setHolDate] = useState<string>('2026-12-24');
  const [holName, setHolName] = useState<string>('');
  const [holType, setHolType] = useState<Holiday['type']>('FERIADO_MUNICIPAL');
  const [holNotes, setHolNotes] = useState<string>('Serventia fechada');
  const [submittingHol, setSubmittingHol] = useState(false);

  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s])), [sectors]);
  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  // Live Vacation Conflict & Substitute Simulator
  const vacationAnalysis = useMemo(() => {
    const targetEmp = employeeMap.get(Number(vacEmpId));
    if (!targetEmp) return null;

    const sector = sectorMap.get(targetEmp.primary_sector_id);
    const sameSectorEmployees = employees.filter(
      (e) => e.active && e.primary_sector_id === targetEmp.primary_sector_id
    );

    // Check overlapping vacations in the same sector
    const overlappingSameSector = vacations.filter((v) => {
      const vEmp = employeeMap.get(v.employee_id);
      if (!vEmp || vEmp.id === targetEmp.id) return false;
      if (vEmp.primary_sector_id !== targetEmp.primary_sector_id) return false;
      return v.start_date <= vacEnd && v.end_date >= vacStart;
    });

    // Find qualified cross-sector substitutes (prioritizing those who can sign if target signs)
    const qualifiedSubstitutes = employees
      .filter((e) => {
        if (!e.active || e.id === targetEmp.id) return false;
        if (e.primary_sector_id === targetEmp.primary_sector_id) return false;
        if (!e.secondary_sector_ids.includes(targetEmp.primary_sector_id)) return false;
        const subOnVac = vacations.some(
          (v) => v.employee_id === e.id && v.start_date <= vacEnd && v.end_date >= vacStart
        );
        return !subOnVac;
      })
      .sort((a, b) => Number(b.can_sign) - Number(a.can_sign));

    const remainingInSector = sameSectorEmployees.length - 1 - overlappingSameSector.length;
    const minRequired = sector?.min_daily_staff || 1;
    const isCriticalConflict = remainingInSector < minRequired;

    // Signer impact check during vacation
    const overlappingSigners = overlappingSameSector.filter((v) => employeeMap.get(v.employee_id)?.can_sign).length;
    const totalSignersInSector = sameSectorEmployees.filter((e) => e.can_sign).length;
    const remainingSigners = totalSignersInSector - (targetEmp.can_sign ? 1 : 0) - overlappingSigners;
    const missingSignerRisk = Boolean(sector?.requires_signer && targetEmp.can_sign && remainingSigners <= 0);

    return {
      targetEmp,
      sector,
      sameSectorCount: sameSectorEmployees.length,
      remainingInSector,
      minRequired,
      overlappingSameSector,
      qualifiedSubstitutes,
      isCriticalConflict,
      remainingSigners,
      missingSignerRisk,
    };
  }, [vacEmpId, vacStart, vacEnd, employees, vacations, employeeMap, sectorMap]);

  // Active Paired Couples List
  const activePairs = useMemo(() => {
    const pairs: {
      emp1: Employee;
      emp2: Employee;
      sameSectorWarning: boolean;
      syncedInCycle: boolean;
    }[] = [];
    const seen = new Set<string>();

    for (const e of employees) {
      if (e.paired_employee_id) {
        const partner = employeeMap.get(e.paired_employee_id);
        if (!partner) continue;
        const key = [e.id, partner.id].sort((a, b) => a - b).join('_');
        if (seen.has(key)) continue;
        seen.add(key);
        pairs.push({
          emp1: e,
          emp2: partner,
          sameSectorWarning: e.primary_sector_id === partner.primary_sector_id,
          syncedInCycle: e.base_day_off_index === partner.base_day_off_index,
        });
      }
    }
    return pairs;
  }, [employees, employeeMap]);

  const handleCreateVacation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    setSubmittingVac(true);
    try {
      const res = await fetch('/api/vacations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          employee_id: Number(vacEmpId),
          start_date: vacStart,
          end_date: vacEnd,
          type: vacType,
          status: vacStatus,
          substitute_employee_id: vacSubId ? Number(vacSubId) : (vacationAnalysis?.qualifiedSubstitutes[0]?.id || null),
          notes: vacNotes || 'Férias cadastradas com verificação de impacto por setor.',
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Erro ao salvar férias');
      }
      setVacNotes('');
      setFeedbackMsg('Período de férias registrado com sucesso e refletido no cálculo automático da escala!');
      onRefresh();
    } catch (err: any) {
      setFeedbackMsg(err.message);
    } finally {
      setSubmittingVac(false);
    }
  };

  const handleDeleteVacation = async (id: number) => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    await fetch(`/api/vacations/${id}`, {
      method: 'DELETE',
      headers: { 'x-admin-password': adminPassword },
    });
    onRefresh();
  };

  const handleLinkPair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    if (pairEmp1 === pairEmp2) {
      setFeedbackMsg('Selecione dois colaboradores diferentes para formar uma dupla de folga.');
      return;
    }
    setSubmittingPair(true);
    try {
      const emp1Obj = employeeMap.get(Number(pairEmp1));
      if (!emp1Obj) return;

      const res = await fetch(`/api/employees/${emp1Obj.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          ...emp1Obj,
          base_day_off_index: Number(pairDayOff),
          paired_employee_id: Number(pairEmp2),
          pair_reason: pairReason,
          pair_mode: pairMode,
          sync_pair_cycle: true,
        }),
      });

      if (!res.ok) throw new Error('Falha ao vincular dupla de folga');
      setFeedbackMsg('Dupla vinculada e sincronizada no mesmo dia do ciclo rotativo (Seg → Sáb)!');
      onRefresh();
    } catch (err: any) {
      setFeedbackMsg(err.message);
    } finally {
      setSubmittingPair(false);
    }
  };

  const handleUnlinkPair = async (emp: Employee) => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    await fetch(`/api/employees/${emp.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-password': adminPassword,
      },
      body: JSON.stringify({
        ...emp,
        paired_employee_id: null,
        pair_reason: '',
      }),
    });
    onRefresh();
  };

  const handleCreateHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    if (!holDate || !holName.trim()) return;
    setSubmittingHol(true);
    try {
      const res = await fetch('/api/holidays', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          date_str: holDate,
          name: holName.trim(),
          type: holType,
          notes: holNotes.trim() || 'Serventia fechada',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao cadastrar feriado');
      setHolName('');
      setFeedbackMsg('Feriado / fechamento da serventia cadastrado e refletido automaticamente em todas as escalas!');
      onRefresh();
    } catch (err: any) {
      setFeedbackMsg(err.message);
    } finally {
      setSubmittingHol(false);
    }
  };

  const handleDeleteHoliday = async (id: number) => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    await fetch(`/api/holidays/${id}`, {
      method: 'DELETE',
      headers: { 'x-admin-password': adminPassword },
    });
    setFeedbackMsg('Feriado removido do calendário da serventia.');
    onRefresh();
  };

  const HOLIDAY_TYPE_LABELS: Record<Holiday['type'], string> = {
    FERIADO_NACIONAL: 'Feriado Nacional',
    FERIADO_MUNICIPAL: 'Feriado Municipal / Estadual',
    RECESSO_FORENSE: 'Recesso Forense / Judiciário',
    PONTO_FACULTATIVO: 'Ponto Facultativo / Fechamento',
  };

  return (
    <div className="space-y-8">
      {feedbackMsg && (
        <div className="bg-slate-900 text-white px-5 py-3.5 rounded-xl flex items-center justify-between text-xs font-medium">
          <span>{feedbackMsg}</span>
          <button
            onClick={() => setFeedbackMsg(null)}
            className="text-slate-300 hover:text-white underline ml-4"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Top Section: 2-Column Split for Vacation Management & Paired Days Off */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Column 1: Smart Vacation Registration with Conflict & Padrinho Detector */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-6">
          <div className="space-y-5">
            <div className="border-b border-slate-200 pb-4">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>Planejamento de Ausências Programadas</span>
                <span aria-hidden="true">·</span>
                <span>Detector de Conflito de Setor</span>
              </div>
              <h2 className="text-lg font-bold text-slate-900 mt-1">
                1. Cadastro Inteligente de Férias com Substituto ("Padrinho")
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Antes de aprovar as férias, o sistema simula se o setor ficará abaixo do efetivo mínimo e sugere automaticamente quem de outro setor tem habilidade secundária para cobrir.
              </p>
            </div>

            <form onSubmit={handleCreateVacation} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Colaborador em Férias
                  </label>
                  <select
                    value={vacEmpId}
                    onChange={(e) => setVacEmpId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  >
                    {employees.map((emp) => {
                      const sec = sectorMap.get(emp.primary_sector_id);
                      return (
                        <option key={emp.id} value={emp.id}>
                          {emp.name} ({sec?.code})
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tipo de Ausência
                  </label>
                  <select
                    value={vacType}
                    onChange={(e) => setVacType(e.target.value as any)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  >
                    <option value="FERIAS_REGULAMENTARES">Férias Regulamentares</option>
                    <option value="ABONO_COMPENSATORIO">Abono / Recesso Compensatório</option>
                    <option value="LICENCA_MEDICA">Licença / Afastamento</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Data de Início
                  </label>
                  <input
                    type="date"
                    value={vacStart}
                    onChange={(e) => setVacStart(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Data de Término
                  </label>
                  <input
                    type="date"
                    value={vacEnd}
                    onChange={(e) => setVacEnd(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              {/* Real-time Impact Analysis Box */}
              {vacationAnalysis && (
                <div
                  className={`p-4 rounded-lg border text-xs space-y-2 ${
                    vacationAnalysis.missingSignerRisk ||
                    vacationAnalysis.overlappingSameSector.length > 0 ||
                    vacationAnalysis.isCriticalConflict
                      ? 'bg-amber-50/80 border-amber-300 text-amber-950'
                      : 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>
                      Simulação de Impacto no Setor: {vacationAnalysis.sector?.name}
                    </span>
                    <span className="font-mono tabular-nums">
                      Restam {vacationAnalysis.remainingInSector} titulares / Mín: {vacationAnalysis.minRequired}
                    </span>
                  </div>

                  {vacationAnalysis.missingSignerRisk && (
                    <p className="text-rose-800 font-semibold">
                      Alerta de Assinatura: {vacationAnalysis.targetEmp.name} assina pelo setor e não restará outro titular que assina em {vacationAnalysis.sector?.name} neste período. Escolha um substituto que assina abaixo.
                    </p>
                  )}

                  {vacationAnalysis.overlappingSameSector.length > 0 ? (
                    <p className="text-amber-900 font-medium">
                      Atenção: Conflito detectado!{' '}
                      {vacationAnalysis.overlappingSameSector.map((v) => v.employee_name).join(', ')} do mesmo setor já possui férias neste período.
                    </p>
                  ) : (
                    <p className="text-emerald-800">
                      Nenhum outro titular de {vacationAnalysis.sector?.code} está de férias neste período.
                    </p>
                  )}

                  <div className="pt-1">
                    <span className="font-semibold">Substitutos de outros setores habilitados para dar assistência: </span>
                    {vacationAnalysis.qualifiedSubstitutes.length > 0 ? (
                      <span>
                        {vacationAnalysis.qualifiedSubstitutes
                          .map(
                            (s) =>
                              `${s.name} (${sectorMap.get(s.primary_sector_id)?.code}${s.can_sign ? ' · Assina' : ''})`
                          )
                          .join(' · ')}
                      </span>
                    ) : (
                      <span className="text-rose-700 font-semibold">
                        Nenhum colaborador de outro setor cadastrado com assistência para este setor!
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Padrinho / Substituto Intersetorial
                  </label>
                  <select
                    value={vacSubId}
                    onChange={(e) => setVacSubId(e.target.value ? Number(e.target.value) : '')}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  >
                    <option value="">Auto-selecionar melhor assistente</option>
                    {vacationAnalysis?.qualifiedSubstitutes.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.name} (Titular: {sectorMap.get(sub.primary_sector_id)?.code}{sub.can_sign ? ' · Assina' : ''})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Status de Aprovação
                  </label>
                  <select
                    value={vacStatus}
                    onChange={(e) => setVacStatus(e.target.value as any)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  >
                    <option value="PLANEJADA">Planejada (Em Análise)</option>
                    <option value="APROVADA">Aprovada pela Serventia</option>
                    <option value="EM_ANDAMENTO">Em Andamento</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Observações de Cobertura
                </label>
                <input
                  type="text"
                  value={vacNotes}
                  onChange={(e) => setVacNotes(e.target.value)}
                  placeholder="Ex: Distribuir atendimento de procurações com Mariana nas manhãs..."
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>

              <button
                type="submit"
                disabled={submittingVac}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                {!isAdminUnlocked && <Lock className="w-3.5 h-3.5" />}
                <Plus className="w-4 h-4" />
                Registrar Férias e Ativar Cobertura Automática na Escala
              </button>
            </form>
          </div>

          {/* Registered Vacations List */}
          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <h3 className="text-xs font-bold text-slate-800">
              Calendário de Férias Cadastradas ({vacations.length})
            </h3>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {vacations.map((v) => (
                <div
                  key={v.id}
                  className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">
                      {v.employee_name}{' '}
                      <span className="font-normal text-slate-500">· {v.sector_name}</span>
                    </div>
                    <div className="text-slate-600 font-mono tabular-nums mt-0.5">
                      {v.start_date.slice(8, 10)}/{v.start_date.slice(5, 7)}/{v.start_date.slice(0, 4)} até{' '}
                      {v.end_date.slice(8, 10)}/{v.end_date.slice(5, 7)}/{v.end_date.slice(0, 4)}
                      {v.substitute_name && (
                        <span className="font-sans text-slate-700"> · Cobertura: <strong>{v.substitute_name}</strong></span>
                      )}
                    </div>
                    {v.notes && <div className="text-[11px] text-slate-500 mt-0.5 truncate">{v.notes}</div>}
                  </div>
                  <button
                    onClick={() => handleDeleteVacation(v.id)}
                    title="Remover período de férias"
                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Column 2: Paired Days Off ("Folgar em Conjunto com Fulano 2") */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-6">
          <div className="space-y-5">
            <div className="border-b border-slate-200 pb-4">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>Folga Casada & Afinidade</span>
                <span aria-hidden="true">·</span>
                <span>Sincronização no Ciclo Segunda → Sábado</span>
              </div>
              <h2 className="text-lg font-bold text-slate-900 mt-1">
                2. Folgas em Conjunto ("Fulano 1 + Fulano 2")
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Vincule dois colaboradores que desejam folgar no mesmo dia (ex.: casais, familiares ou carona compartilhada). O sistema sincroniza o dia base do ciclo para que avancem juntos de Segunda até Sábado toda semana.
              </p>
            </div>

            <form onSubmit={handleLinkPair} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Colaborador 1
                  </label>
                  <select
                    value={pairEmp1}
                    onChange={(e) => setPairEmp1(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  >
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({sectorMap.get(emp.primary_sector_id)?.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Colaborador 2 (Par Preferencial)
                  </label>
                  <select
                    value={pairEmp2}
                    onChange={(e) => setPairEmp2(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  >
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({sectorMap.get(emp.primary_sector_id)?.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Same-sector Warning Check */}
              {(() => {
                const e1 = employeeMap.get(Number(pairEmp1));
                const e2 = employeeMap.get(Number(pairEmp2));
                if (e1 && e2 && e1.id !== e2.id && e1.primary_sector_id === e2.primary_sector_id) {
                  const sec = sectorMap.get(e1.primary_sector_id);
                  return (
                    <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-950">
                      <strong>Alerta de Impacto Setorial:</strong> {e1.name} e {e2.name} pertencem ao mesmo setor ({sec?.name}). Se folgarem juntos, o sistema precisará alocar automaticamente um assistente de outro setor neste dia.
                    </div>
                  );
                }
                if (e1 && e2 && e1.id !== e2.id) {
                  return (
                    <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-300 text-xs text-emerald-950">
                      <strong>Combinação Ideal (Setores Diferentes):</strong> Como atuam em setores distintos ({sectorMap.get(e1.primary_sector_id)?.code} e {sectorMap.get(e2.primary_sector_id)?.code}), a folga conjunta não desfalca o mesmo setor simultaneamente.
                    </div>
                  );
                }
                return null;
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dia Base no Ciclo Inicial
                  </label>
                  <select
                    value={pairDayOff}
                    onChange={(e) => setPairDayOff(Number(e.target.value) as DayIndex)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  >
                    {([0, 1, 2, 3, 4, 5] as DayIndex[]).map((d) => (
                      <option key={d} value={d}>
                        {DAY_SHORT_NAMES[d]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Prioridade da Regra
                  </label>
                  <select
                    value={pairMode}
                    onChange={(e) => setPairMode(e.target.value as any)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  >
                    <option value="PREFERENCIAL">Preferencial (Se Setor Permitir)</option>
                    <option value="ESTRITO">Fixo (Folgarem Sempre Juntos)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Motivo / Vínculo
                  </label>
                  <input
                    type="text"
                    value={pairReason}
                    onChange={(e) => setPairReason(e.target.value)}
                    placeholder="Ex: Cônjuges, Carona..."
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submittingPair}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                {!isAdminUnlocked && <Lock className="w-3.5 h-3.5" />}
                <Users className="w-4 h-4" />
                Vincular Dupla e Sincronizar Ciclo Rotativo
              </button>
            </form>
          </div>

          {/* Active Paired Employees List */}
          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <h3 className="text-xs font-bold text-slate-800">
              Duplas de Folga Conjunta Ativas ({activePairs.length})
            </h3>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {activePairs.map(({ emp1, emp2, sameSectorWarning, syncedInCycle }) => (
                <div
                  key={`${emp1.id}_${emp2.id}`}
                  className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900">
                      {emp1.name} ({sectorMap.get(emp1.primary_sector_id)?.code}) + {emp2.name} ({sectorMap.get(emp2.primary_sector_id)?.code})
                    </div>
                    <div className="text-slate-600 mt-0.5">
                      <span>{emp1.pair_reason || 'Folga em conjunto'}</span>
                      <span aria-hidden="true"> · </span>
                      <span>Modo: {emp1.pair_mode}</span>
                      <span aria-hidden="true"> · </span>
                      <span className={syncedInCycle ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                        {syncedInCycle
                          ? `Sincronizados (Ciclo base: ${DAY_SHORT_NAMES[emp1.base_day_off_index]})`
                          : 'Dias base diferentes'}
                      </span>
                    </div>
                    {sameSectorWarning && (
                      <div className="text-[11px] text-amber-700 mt-0.5">
                        Mesmo setor: requer assistência externa nos dias de folga da dupla.
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => handleUnlinkPair(emp1)}
                    title="Desvincular dupla"
                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Holidays & Notary Office Closure Calendar Section */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>Calendário Oficial da Serventia</span>
            <span aria-hidden="true">·</span>
            <span>Feriados Nacionais, Municipais e Recessos</span>
          </div>
          <h2 className="text-lg font-bold text-slate-900 mt-1">
            3. Feriados em que a Serventia Estará Fechada ({holidays.length})
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Os feriados nacionais já vêm pré-cadastrados. Adicione feriados municipais, estaduais, recessos ou dias sem expediente abaixo: a escala, o Mural da Semana, a IA e os alertas marcarão automaticamente o dia como <strong>Serventia Fechada</strong>.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Add Holiday Form (5 cols) */}
          <form onSubmit={handleCreateHoliday} className="lg:col-span-5 space-y-3.5 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-bold text-slate-900">
              Cadastrar Novo Feriado ou Dia Fechado
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Data do Fechamento
                </label>
                <input
                  type="date"
                  required
                  value={holDate}
                  onChange={(e) => setHolDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tipo
                </label>
                <select
                  value={holType}
                  onChange={(e) => setHolType(e.target.value as Holiday['type'])}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                >
                  <option value="FERIADO_MUNICIPAL">Feriado Municipal / Estadual</option>
                  <option value="FERIADO_NACIONAL">Feriado Nacional</option>
                  <option value="RECESSO_FORENSE">Recesso Forense / Judiciário</option>
                  <option value="PONTO_FACULTATIVO">Ponto Facultativo</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nome do Feriado / Motivo
              </label>
              <input
                type="text"
                required
                value={holName}
                onChange={(e) => setHolName(e.target.value)}
                placeholder="Ex: Aniversário da Cidade, Padroeiro, Véspera de Natal..."
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Observação (Opcional)
              </label>
              <input
                type="text"
                value={holNotes}
                onChange={(e) => setHolNotes(e.target.value)}
                placeholder="Ex: Serventia fechada conforme Provimento..."
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>

            <button
              type="submit"
              disabled={submittingHol}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors"
            >
              {!isAdminUnlocked && <Lock className="w-3.5 h-3.5" />}
              <CalendarOff className="w-4 h-4" />
              Salvar Feriado / Dia Sem Expediente
            </button>
          </form>

          {/* Registered Holidays List (7 cols) */}
          <div className="lg:col-span-7 space-y-2.5">
            <div className="text-xs font-bold text-slate-800">
              Datas Cadastradas de Fechamento ({holidays.length})
            </div>
            {holidays.length === 0 ? (
              <div className="p-6 rounded-lg bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
                Nenhum feriado cadastrado. Utilize o formulário ao lado para adicionar feriados.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
                {holidays.map((h) => (
                  <div
                    key={h.id}
                    className="p-3 rounded-lg bg-sky-50/60 border border-sky-200 flex items-center justify-between gap-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums font-bold text-sky-950">
                          {h.date_str.slice(8, 10)}/{h.date_str.slice(5, 7)}/{h.date_str.slice(0, 4)}
                        </span>
                        <span className="font-semibold text-slate-900 truncate">{h.name}</span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5 truncate">
                        {HOLIDAY_TYPE_LABELS[h.type] || h.type}
                        {h.notes ? ` · ${h.notes}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteHoliday(h.id)}
                      title="Remover feriado"
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Strategic Ideas Section requested by the user ("ME DE IDEIAS PARA FACILITAR ESTA PARTE, INCLUSIVE O CADASTRO DE FERIAS") */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>Consultoria Operacional para Tabelionatos e Registros</span>
            <span aria-hidden="true">·</span>
            <span>Ferramentas Práticas já Integradas neste Sistema</span>
          </div>
          <h2 className="text-lg font-bold text-slate-900 mt-1">
            5 Ideias Práticas Implementadas para Facilitar Férias, Folgas Conjuntas e Cobertura de Setores
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/60 space-y-2">
            <div className="text-xs font-bold text-slate-900">
              01. Regra da "Dupla Intersetorial" para Folgas Casadas
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Quando dois colaboradores pedem para folgar juntos (cônjuges ou carona), o ideal é que pertençam a <strong>setores diferentes</strong> (ex.: um do Balcão e outro de Reconhecimento de Firma). Se forem do mesmo setor, cadastre pelo menos 1 escrevente de outro setor com habilidade de assistência para cobrir o dia da folga dupla.
            </p>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/60 space-y-2">
            <div className="text-xs font-bold text-slate-900">
              02. "Padrinho de Férias" Pré-Escalado (Shadowing)
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              No cadastro de férias acima, cada período exige um <strong>Substituto Intersetorial</strong>. Na semana anterior à saída de férias, o substituto já atua 1 hora por dia no setor para receber as pendências de escrituras ou procurações em andamento, evitando gargalos no balcão.
            </p>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/60 space-y-2">
            <div className="text-xs font-bold text-slate-900">
              03. Ciclo Escalonado (Folga Seg → Sáb Justa)
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              O ciclo progressivo (quem folga Segunda nesta semana folga Terça na próxima, até Sábado) elimina reclamações de favoritismo: a cada 6 semanas, <strong>todos os escreventes têm exatamente 1 Sábado livre e 1 Sexta+Segunda ("feriadão" na virada Sáb→Seg)</strong> de forma 100% previsível.
            </p>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/60 space-y-2">
            <div className="text-xs font-bold text-slate-900">
              04. Travamento de Conflito Sazonal de Férias
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Nunca permita que dois titulares do mesmo setor (ex.: Procurações ou Escrituras) tirem férias simultâneas. O simulador acima bloqueia visualmente colisões no mesmo setor e verifica quantos titulares restam em relação ao mínimo diário exigido.
            </p>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/60 space-y-2">
            <div className="text-xs font-bold text-slate-900">
              05. Permuta Autônoma com Validação de Competência
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Em vez de o gestor gastar horas procurando quem pode trocar de folga com quem, a aba <strong>Relatórios & Trocas</strong> cruza automaticamente quem folga no dia desejado e possui habilitação técnica para cobrir o setor do solicitante sem gerar déficit.
            </p>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/60 space-y-2">
            <div className="text-xs font-bold text-slate-900">
              06. Mapa de Polivalência ("Colchão de Segurança")
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Todo setor crítico do cartório (Caixa, Reconhecimento e Procurações) deve ter no mínimo <strong>3 colaboradores de outros setores</strong> habilitados como apoio secundário. Assim, nem atestados médicos inesperados param o atendimento.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
