import React, { useState, useMemo } from 'react';
import {
  Sector,
  Employee,
  Vacation,
  WeekScheduleResponse,
  DAY_NAMES,
  DAY_SHORT_NAMES,
  DayIndex,
} from '../types';
import {
  Search,
  Calendar,
  Users,
  Printer,
  Share2,
  Check,
  Lock,
  Building2,
  UserCheck,
  Clock,
  CalendarOff,
} from 'lucide-react';

export type PublicViewMode = 'DIA' | 'PESSOA' | 'SETOR' | 'SEMANA';

interface EmployeePortalViewProps {
  cartorioName: string;
  sectors: Sector[];
  employees: Employee[];
  vacations: Vacation[];
  schedule: WeekScheduleResponse;
  viewMode: PublicViewMode;
  onChangeViewMode: (mode: PublicViewMode) => void;
  onChangeWeek: (newWeekStart: string) => void;
  onOpenAdminLogin: () => void;
  isAdminUnlocked: boolean;
  onGoToRegisterTeam?: () => void;
}

export const EmployeePortalView: React.FC<EmployeePortalViewProps> = ({
  cartorioName,
  sectors,
  employees,
  schedule,
  viewMode,
  onChangeViewMode,
  onChangeWeek,
  onOpenAdminLogin,
  isAdminUnlocked,
  onGoToRegisterTeam,
}) => {
  const [selectedDayIndex, setSelectedDayIndex] = useState<DayIndex>(0);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | ''>('');
  const [selectedSectorId, setSelectedSectorId] = useState<number>(sectors[0]?.id || 1);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s])), [sectors]);
  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const activeEmployees = useMemo(() => employees.filter((e) => e.active), [employees]);

  const currentEmployee = useMemo(() => {
    if (selectedEmployeeId) {
      return employeeMap.get(Number(selectedEmployeeId)) || activeEmployees[0] || null;
    }
    return activeEmployees[0] || null;
  }, [selectedEmployeeId, employeeMap, activeEmployees]);

  const currentSector = useMemo(() => {
    return sectorMap.get(Number(selectedSectorId)) || sectors[0] || null;
  }, [selectedSectorId, sectorMap, sectors]);

  const handleCopyShareLink = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('visao', 'colaborador');
    navigator.clipboard.writeText(url.toString());
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const shiftWeek = (deltaWeeks: number) => {
    const [y, m, d] = schedule.week_start.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaWeeks * 7, 12, 0, 0));
    const ny = dt.getUTCFullYear();
    const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const nd = String(dt.getUTCDate()).padStart(2, '0');
    onChangeWeek(`${ny}-${nm}-${nd}`);
  };

  return (
    <div className="space-y-6">
      {/* Public Header & Mode Switcher (hidden on print when Mural has its own clean print header) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 no-print">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>Painel de Consulta de Escalas</span>
            <span aria-hidden="true">·</span>
            <span>Semana {schedule.days[0]?.short_date} a {schedule.days[5]?.short_date}</span>
            <span aria-hidden="true">·</span>
            <span>{schedule.cycle_step_label}</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Escala de Trabalho e Folgas — {cartorioName}
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Consulte abaixo a escala do dia, pesquise por uma pessoa específica ou visualize a lotação de cada setor por dia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 no-print">
          <button
            onClick={handleCopyShareLink}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {copiedLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Share2 className="w-4 h-4" />}
            {copiedLink ? 'Link Copiado' : 'Compartilhar Escala'}
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            Imprimir
          </button>
        </div>
      </div>

      {/* Interactive View Selector Tabs + Week Navigation */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 no-print">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg">
          <button
            onClick={() => onChangeViewMode('DIA')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'DIA'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            1. Escala do Dia
          </button>
          <button
            onClick={() => onChangeViewMode('PESSOA')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'PESSOA'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            2. Por Pessoa Específica
          </button>
          <button
            onClick={() => onChangeViewMode('SETOR')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'SETOR'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            3. Por Setor por Dia
          </button>
          <button
            onClick={() => onChangeViewMode('SEMANA')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'SEMANA'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            4. Mural Completo da Semana
          </button>
        </div>

        {/* Week Navigation */}
        <div className="flex items-center gap-2 self-end md:self-auto">
          <button
            onClick={() => shiftWeek(-1)}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            ← Semana Anterior
          </button>
          <div className="px-3 py-1.5 text-xs font-mono tabular-nums font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg whitespace-nowrap shrink-0">
            {schedule.days[0]?.short_date} a {schedule.days[5]?.short_date}
          </div>
          <button
            onClick={() => shiftWeek(1)}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Próxima Semana (+1 Dia Folga) →
          </button>
        </div>
      </div>

      {/* Empty State when 0 employees are registered yet */}
      {activeEmployees.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-5">
          <div className="max-w-xl mx-auto space-y-2">
            <div className="text-xs font-semibold text-slate-500">
              Setores Pré-Configurados · Aguardando Cadastro da Equipe
            </div>
            <h2 className="text-xl font-bold text-slate-900">
              Os 6 setores do cartório já estão prontos com suas cores!
            </h2>
            <p className="text-sm text-slate-600">
              Para iniciar, entre com a senha de administrador (<code className="font-mono font-bold">1234</code>) para cadastrar as pessoas em cada setor e fazer a primeira organização automática com ajuda da IA.
            </p>
          </div>

          {/* Preview of the 6 Pre-registered Sectors */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 max-w-4xl mx-auto text-left">
            {sectors.map((sec) => (
              <div key={sec.id} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="flex items-center gap-2">
                  <span
                    className="w-3 h-3 rounded-xs shrink-0"
                    style={{ backgroundColor: sec.color_hex }}
                  />
                  <span className="text-xs font-bold text-slate-900">{sec.code}</span>
                </div>
                <div className="text-xs font-semibold text-slate-800 mt-1 truncate">{sec.name}</div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                  Mínimo: {sec.min_daily_staff}/dia
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2">
            {isAdminUnlocked && onGoToRegisterTeam ? (
              <button
                onClick={onGoToRegisterTeam}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                <Users className="w-4 h-4" />
                Ir para Cadastro de Pessoas e Setores
              </button>
            ) : (
              <button
                onClick={onOpenAdminLogin}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                <Lock className="w-4 h-4" />
                Entrar como Administrador (Senha: 1234) para Cadastrar Pessoas
              </button>
            )}
          </div>
        </div>
      ) : !schedule.is_scheduled ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 mx-auto flex items-center justify-center">
            <CalendarOff className="w-5 h-5" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h2 className="text-lg font-bold text-slate-900">
              Escala de {schedule.days[0]?.short_date} a {schedule.days[5]?.short_date} ainda não publicada
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              A administração ainda não gerou a escala desta semana. Assim que a escala semanal ou mensal for comandada no painel administrativo, ela aparecerá aqui automaticamente.
            </p>
          </div>
          {schedule.summary.total_holidays_in_week > 0 && (
            <div className="max-w-md mx-auto bg-sky-50 border border-sky-200 rounded-lg px-4 py-2.5 text-xs text-sky-900">
              <strong>Feriados nesta semana (Serventia Fechada):</strong>{' '}
              {schedule.days
                .filter((d) => d.is_holiday)
                .map((d) => `${d.short_date} (${d.holiday_name})`)
                .join(' · ')}
            </div>
          )}
          {!isAdminUnlocked && (
            <div className="pt-1">
              <button
                onClick={onOpenAdminLogin}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                Entrar como Administrador para Gerar Escala
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* ==================== VIEW 1: ESCALA DO DIA ==================== */}
          {viewMode === 'DIA' && (
            <div className="space-y-6">
              {/* Day Selector Strip (Segunda .. Sábado) */}
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs font-semibold text-slate-500 mb-3">
                  Selecione o Dia da Semana para Visualizar a Escala Completa do Dia:
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {schedule.days.map((d) => {
                    const isSelected = selectedDayIndex === d.day_index;
                    const dayAssigns = schedule.assignments.filter((a) => a.day_index === d.day_index);
                    const workingCount = dayAssigns.filter(
                      (a) => a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA'
                    ).length;
                    const offCount = dayAssigns.filter(
                      (a) => a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA'
                    ).length;

                    return (
                      <button
                        key={d.day_index}
                        onClick={() => setSelectedDayIndex(d.day_index)}
                        className={`p-3 rounded-lg border text-left transition-all ${
                          isSelected
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-900 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold">{DAY_SHORT_NAMES[d.day_index]}</span>
                          <span
                            className={`text-xs font-mono tabular-nums ${
                              isSelected ? 'text-slate-300' : 'text-slate-500'
                            }`}
                          >
                            {d.short_date}
                          </span>
                        </div>
                        <div
                          className={`text-[11px] mt-1.5 font-mono tabular-nums ${
                            isSelected ? 'text-slate-300' : d.is_holiday ? 'text-sky-800 font-semibold' : 'text-slate-600'
                          }`}
                        >
                          {d.is_holiday ? `FECHADO · ${d.holiday_name}` : `${workingCount} presentes · ${offCount} folga`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Holiday Closed Notice or Sectors Grid for the Selected Day */}
              {schedule.days[selectedDayIndex]?.is_holiday ? (
                <div className="bg-sky-50 border border-sky-200 rounded-xl p-8 text-center space-y-2">
                  <div className="text-xs font-semibold text-sky-700">
                    {DAY_NAMES[selectedDayIndex]} ({schedule.days[selectedDayIndex]?.short_date}) · Feriado / Sem Expediente
                  </div>
                  <h3 className="text-xl font-bold text-slate-900">
                    Serventia Fechada — {schedule.days[selectedDayIndex]?.holiday_name}
                  </h3>
                  <p className="text-sm text-slate-600 max-w-xl mx-auto">
                    Não há expediente nem atendimento ao público nesta data. O ciclo rotativo semanal segue normalmente nos demais dias úteis.
                  </p>
                </div>
              ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {sectors.map((sec) => {
                  const dayAssigns = schedule.assignments.filter((a) => a.day_index === selectedDayIndex);
                  // Employees working in this sector today (either titular or assisting from another sector)
                  const workingInSector = dayAssigns.filter(
                    (a) =>
                      a.assigned_sector_id === sec.id &&
                      (a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA')
                  );
                  // Titular employees of this sector who are off or on vacation or assisting elsewhere today
                  const absentOrAssistingOut = dayAssigns.filter(
                    (a) =>
                      a.primary_sector_id === sec.id &&
                      (a.status === 'FOLGA_CICLO' ||
                        a.status === 'FOLGA_TROCADA' ||
                        a.status === 'FERIAS' ||
                        a.assigned_sector_id !== sec.id)
                  );

                  return (
                    <div
                      key={sec.id}
                      className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between"
                    >
                      <div>
                        <div
                          className="px-4 py-3 border-b flex items-center justify-between"
                          style={{
                            backgroundColor: `${sec.color_hex}12`,
                            borderColor: `${sec.color_hex}40`,
                          }}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className="w-3.5 h-3.5 rounded-xs shrink-0"
                              style={{ backgroundColor: sec.color_hex }}
                            />
                            <h3 className="text-sm font-bold text-slate-900">{sec.name}</h3>
                            <span className="text-xs font-mono text-slate-500">({sec.code})</span>
                          </div>
                          <span className="text-xs font-mono tabular-nums font-semibold text-slate-800">
                            {workingInSector.length} presentes (Mín: {sec.min_daily_staff})
                          </span>
                        </div>

                        <div className="p-4 space-y-2.5">
                          {sec.requires_signer && workingInSector.filter((a) => a.can_sign).length === 0 && (
                            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-800">
                              Atenção: sem escrevente que assina escalado neste dia
                            </div>
                          )}
                          <div className="text-[11px] font-semibold text-slate-500">
                            Atuando neste setor na {DAY_NAMES[selectedDayIndex]}:
                          </div>
                          {workingInSector.length === 0 ? (
                            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                              Nenhum colaborador escalado neste setor hoje.
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {workingInSector.map((a) => {
                                const originSec = sectorMap.get(a.primary_sector_id);
                                return (
                                  <div
                                    key={a.employee_id}
                                    onClick={() => {
                                      setSelectedEmployeeId(a.employee_id);
                                      onChangeViewMode('PESSOA');
                                    }}
                                    className="p-2.5 rounded-lg border border-slate-200 hover:border-slate-300 bg-slate-50/70 flex items-center justify-between cursor-pointer text-xs"
                                  >
                                    <div>
                                      <div className="font-bold text-slate-900">{a.employee_name}</div>
                                      <div className="text-[11px] text-slate-500">
                                        {a.is_assistance ? (
                                          <span className="text-indigo-700 font-semibold">
                                            Em Assistência (Titular de {originSec?.name})
                                          </span>
                                        ) : (
                                          <span>Titular do Setor</span>
                                        )}
                                        {a.can_sign && (
                                          <span className="text-indigo-700 font-semibold"> · Assina pelo setor</span>
                                        )}
                                      </div>
                                    </div>
                                    <span className="text-[11px] font-semibold text-emerald-700">
                                      Presente
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>

                      {absentOrAssistingOut.length > 0 && (
                        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 space-y-1.5">
                          <div className="text-[11px] font-semibold text-slate-500">
                            Ausências / Realocações do Setor Hoje:
                          </div>
                          {absentOrAssistingOut.map((a) => (
                            <div
                              key={a.employee_id}
                              className="flex items-center justify-between text-xs text-slate-600"
                            >
                              <span>{a.employee_name}</span>
                              <span className="font-medium text-slate-800">
                                {a.status === 'FERIAS'
                                  ? 'Em Férias'
                                  : a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA'
                                  ? 'Folga do Dia'
                                  : `Apoiando ${sectorMap.get(a.assigned_sector_id)?.name}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              )}
            </div>
          )}

          {/* ==================== VIEW 2: POR PESSOA ESPECÍFICA ==================== */}
          {viewMode === 'PESSOA' && (
            <div className="space-y-6">
              {/* Employee Selector Bar */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Selecione o Colaborador para Ver sua Escala Individual e Próximas Folgas:
                  </label>
                  <select
                    value={currentEmployee?.id || ''}
                    onChange={(e) => setSelectedEmployeeId(Number(e.target.value))}
                    className="w-full sm:w-96 px-3.5 py-2 text-sm font-semibold bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-slate-900"
                  >
                    {activeEmployees.map((emp) => {
                      const sec = sectorMap.get(emp.primary_sector_id);
                      return (
                        <option key={emp.id} value={emp.id}>
                          {emp.name} — Setor: {sec?.name} ({sec?.code})
                        </option>
                      );
                    })}
                  </select>
                </div>

                {currentEmployee && (
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                    {(() => {
                      const priSec = sectorMap.get(currentEmployee.primary_sector_id);
                      return (
                        <div className="flex items-center gap-2">
                          <span
                            className="w-3.5 h-3.5 rounded-xs shrink-0"
                            style={{ backgroundColor: priSec?.color_hex }}
                          />
                          <span>
                            Setor Principal: <strong className="text-slate-900">{priSec?.name}</strong>
                          </span>
                        </div>
                      );
                    })()}
                    <span aria-hidden="true">·</span>
                    <span>
                      Assistência Habilitada:{' '}
                      <strong className="text-slate-900">
                        {currentEmployee.secondary_sector_ids.length > 0
                          ? currentEmployee.secondary_sector_ids
                              .map((id) => sectorMap.get(id)?.name)
                              .filter(Boolean)
                              .join(', ')
                          : 'Apenas setor principal'}
                      </strong>
                    </span>
                  </div>
                )}
              </div>

              {currentEmployee && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900">{currentEmployee.name}</h2>
                      <p className="text-xs text-slate-500">
                        {currentEmployee.can_sign ? (
                          <strong className="text-indigo-700">Escrevente que assina pelo setor</strong>
                        ) : (
                          <span>{currentEmployee.role || 'Escrevente'}</span>
                        )}
                        {currentEmployee.paired_employee_id && (
                          <>
                            {' '}
                            · Folga em conjunto preferencial com{' '}
                            <strong className="text-slate-800">
                              {employeeMap.get(currentEmployee.paired_employee_id)?.name}
                            </strong>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Weekly Days Cards */}
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-3">
                      Escala de Segunda a Sábado ({schedule.days[0]?.short_date} a {schedule.days[5]?.short_date})
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                      {schedule.days.map((day) => {
                        const assign = schedule.assignments.find(
                          (a) => a.employee_id === currentEmployee.id && a.day_index === day.day_index
                        );
                        const assignedSec = assign ? sectorMap.get(assign.assigned_sector_id) : null;
                        const isOff = assign?.status === 'FOLGA_CICLO' || assign?.status === 'FOLGA_TROCADA';
                        const isVac = assign?.status === 'FERIAS';
                        const isHoliday = day.is_holiday || assign?.status === 'FERIADO';
                        const isAssist = assign?.is_assistance;

                        return (
                          <div
                            key={day.day_index}
                            className={`p-4 rounded-lg border ${
                              isHoliday
                                ? 'bg-sky-50 border-sky-300 text-sky-950'
                                : isOff
                                ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                                : isVac
                                ? 'bg-amber-50/70 border-amber-300 text-amber-950'
                                : 'bg-white border-slate-200'
                            }`}
                            style={
                              !isHoliday && !isOff && !isVac && assignedSec
                                ? {
                                    borderColor: isAssist ? assignedSec.color_hex : `${assignedSec.color_hex}66`,
                                    backgroundColor: isAssist ? `${assignedSec.color_hex}12` : '#FFFFFF',
                                  }
                                : undefined
                            }
                          >
                            <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-200/80">
                              <span className="font-bold text-slate-900">{DAY_SHORT_NAMES[day.day_index]}</span>
                              <span className="font-mono tabular-nums text-slate-500">{day.short_date}</span>
                            </div>

                            <div className="mt-3 space-y-1.5">
                              {isHoliday ? (
                                <>
                                  <div className="text-sm font-bold text-sky-900">FERIADO</div>
                                  <div className="text-xs font-semibold text-sky-800">
                                    Serventia Fechada
                                  </div>
                                  <div className="text-[11px] text-sky-700">
                                    {day.holiday_name}
                                  </div>
                                </>
                              ) : isOff ? (
                                <>
                                  <div className="text-sm font-bold text-emerald-800">DIA DE FOLGA</div>
                                  <div className="text-xs text-emerald-700">
                                    {assign?.status === 'FOLGA_TROCADA' ? 'Folga por Troca' : 'Folga do Ciclo'}
                                  </div>
                                  {assign?.paired_together_today && currentEmployee.paired_employee_id && (
                                    <div className="text-[11px] font-semibold text-emerald-900 pt-1">
                                      Junto c/ {employeeMap.get(currentEmployee.paired_employee_id)?.name}
                                    </div>
                                  )}
                                </>
                              ) : isVac ? (
                                <>
                                  <div className="text-sm font-bold text-amber-800">EM FÉRIAS</div>
                                  <div className="text-xs text-amber-700">{assign?.note}</div>
                                </>
                              ) : (
                                <>
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                                      style={{ backgroundColor: assignedSec?.color_hex }}
                                    />
                                    <span className="text-xs font-bold text-slate-900">
                                      {assignedSec?.name}
                                    </span>
                                  </div>
                                  <div className="text-xs text-slate-600">
                                    {isAssist
                                      ? `Em Assistência (Titular: ${sectorMap.get(currentEmployee.primary_sector_id)?.name})`
                                      : 'Atuação no Setor Principal'}
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Next 6 Weeks Cycle Rotation Preview */}
                  <div className="pt-4 border-t border-slate-200">
                    <h3 className="text-sm font-bold text-slate-900 mb-1">
                      Ciclo Automático das Próximas 6 Semanas (Segunda → Terça → Quarta → Quinta → Sexta → Sábado)
                    </h3>
                    <p className="text-xs text-slate-500 mb-3">
                      Sua folga avança automaticamente 1 dia por semana até chegar no Sábado e reiniciar na Segunda-feira.
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                      {schedule.next_6_weeks_cycle.map((wk, idx) => {
                        const dayOffIdx = wk.employee_days_off[currentEmployee.id] ?? 0;
                        return (
                          <div
                            key={wk.week_start}
                            className={`p-3 rounded-lg border ${
                              idx === 0
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 border-slate-200 text-slate-900'
                            }`}
                          >
                            <div
                              className={`text-[11px] font-mono tabular-nums ${
                                idx === 0 ? 'text-slate-300' : 'text-slate-500'
                              }`}
                            >
                              {idx === 0 ? 'Esta Semana' : `+${idx}ª Semana`} ({wk.week_label})
                            </div>
                            <div className="text-sm font-bold mt-1">
                              Folga: {DAY_SHORT_NAMES[dayOffIdx as DayIndex]}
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

          {/* ==================== VIEW 3: POR SETOR POR DIA ==================== */}
          {viewMode === 'SETOR' && (
            <div className="space-y-6">
              {/* Sector Selector Buttons with Color Coding */}
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs font-semibold text-slate-500 mb-3">
                  Escolha o Setor para Visualizar a Escala Diária (Segunda a Sábado):
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {sectors.map((sec) => {
                    const isSelected = currentSector?.id === sec.id;
                    const count = activeEmployees.filter((e) => e.primary_sector_id === sec.id).length;
                    return (
                      <button
                        key={sec.id}
                        onClick={() => setSelectedSectorId(sec.id)}
                        className={`p-3 rounded-lg border text-left transition-all ${
                          isSelected
                            ? 'ring-2 ring-slate-900 border-slate-900 bg-slate-50'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-3 h-3 rounded-xs shrink-0"
                              style={{ backgroundColor: sec.color_hex }}
                            />
                            <span className="text-xs font-bold text-slate-900">{sec.code}</span>
                          </div>
                          <span className="text-[11px] font-mono tabular-nums text-slate-500">
                            Mín: {sec.min_daily_staff}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-800 mt-1 truncate">{sec.name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {count} titular(es)
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Sector Day-by-Day Breakdown (Monday to Saturday) */}
              {currentSector && (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div
                    className="px-6 py-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    style={{
                      backgroundColor: `${currentSector.color_hex}12`,
                      borderColor: `${currentSector.color_hex}40`,
                    }}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-4 h-4 rounded-xs shrink-0"
                        style={{ backgroundColor: currentSector.color_hex }}
                      />
                      <div>
                        <h2 className="text-lg font-bold text-slate-900">
                          Setor: {currentSector.name} ({currentSector.code})
                        </h2>
                        <p className="text-xs text-slate-600">{currentSector.description}</p>
                      </div>
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-700">
                      Efetivo Mínimo Diário: <strong>{currentSector.min_daily_staff}</strong> · Ideal:{' '}
                      <strong>{currentSector.ideal_daily_staff}</strong>
                    </div>
                  </div>

                  <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
                    {schedule.days.map((day) => {
                      const dayAssigns = schedule.assignments.filter((a) => a.day_index === day.day_index);
                      const workingHere = dayAssigns.filter(
                        (a) =>
                          a.assigned_sector_id === currentSector.id &&
                          (a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA')
                      );
                      const offFromSector = dayAssigns.filter(
                        (a) =>
                          a.primary_sector_id === currentSector.id &&
                          (a.status === 'FOLGA_CICLO' ||
                            a.status === 'FOLGA_TROCADA' ||
                            a.status === 'FERIAS')
                      );

                      const belowMin = !day.is_holiday && workingHere.length < currentSector.min_daily_staff;
                      const signersHere = workingHere.filter((a) => a.can_sign).length;
                      const missingSigner = !day.is_holiday && currentSector.requires_signer && signersHere === 0;

                      return (
                        <div
                          key={day.day_index}
                          className={`rounded-lg border p-3.5 flex flex-col justify-between space-y-3 ${
                            day.is_holiday
                              ? 'border-sky-300 bg-sky-50/70'
                              : 'border-slate-200 bg-slate-50/50'
                          }`}
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                              <div>
                                <div className="text-xs font-bold text-slate-900">
                                  {DAY_SHORT_NAMES[day.day_index]}
                                </div>
                                <div className="text-[11px] font-mono tabular-nums text-slate-500">
                                  {day.short_date}
                                </div>
                              </div>
                              {day.is_holiday ? (
                                <span className="text-[10px] font-bold text-sky-800">FECHADO</span>
                              ) : (
                                <span
                                  className={`text-xs font-mono tabular-nums font-bold ${
                                    belowMin || missingSigner ? 'text-rose-700' : 'text-emerald-700'
                                  }`}
                                >
                                  {workingHere.length}/{currentSector.min_daily_staff}
                                </span>
                              )}
                            </div>

                            {day.is_holiday ? (
                              <div className="p-2.5 rounded bg-white/80 border border-sky-200 text-xs text-sky-900 space-y-1">
                                <div className="font-bold">Feriado — Serventia Fechada</div>
                                <div className="text-[11px] text-sky-800">{day.holiday_name}</div>
                              </div>
                            ) : (
                              <>
                                {missingSigner && (
                                  <div className="p-2 rounded bg-rose-50 border border-rose-200 text-[10px] font-semibold text-rose-800">
                                    Sem escrevente que assina
                                  </div>
                                )}

                                <div className="space-y-1.5">
                                  <div className="text-[11px] font-semibold text-slate-500">
                                    Escalados no dia:
                                  </div>
                                  {workingHere.length === 0 ? (
                                    <div className="text-xs text-rose-700 font-medium">
                                      Sem titular presente
                                    </div>
                                  ) : (
                                    workingHere.map((a) => (
                                      <div
                                        key={a.employee_id}
                                        className="p-2 rounded bg-white border border-slate-200 text-xs"
                                      >
                                        <div className="font-semibold text-slate-900">
                                          {a.employee_name}
                                        </div>
                                        {a.can_sign && (
                                          <div className="text-[10px] font-semibold text-indigo-700 mt-0.5">
                                            Assina pelo setor
                                          </div>
                                        )}
                                        {a.is_assistance && (
                                          <div className="text-[10px] font-semibold text-slate-600 mt-0.5">
                                            Assistência (Origem: {sectorMap.get(a.primary_sector_id)?.code})
                                          </div>
                                        )}
                                      </div>
                                    ))
                                  )}
                                </div>
                              </>
                            )}
                          </div>

                          {offFromSector.length > 0 && (
                            <div className="pt-2 border-t border-slate-200 space-y-1">
                              <div className="text-[10px] font-semibold text-slate-400">
                                Em Folga / Férias:
                              </div>
                              {offFromSector.map((a) => (
                                <div
                                  key={a.employee_id}
                                  className="text-[11px] text-slate-600 flex items-center justify-between"
                                >
                                  <span className="truncate">{a.employee_name}</span>
                                  <span className="text-[10px] font-medium text-slate-500">
                                    {a.status === 'FERIAS' ? 'Férias' : 'Folga'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== VIEW 4: MURAL COMPLETO DA SEMANA ==================== */}
          {viewMode === 'SEMANA' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden print-container">
              {/* Dedicated Print-Only Document Header for an Organized Printed Sheet */}
              <div className="print-only pb-3 mb-3 border-b-2 border-slate-900">
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                      Mural Semanal de Escala de Trabalho e Folgas
                    </div>
                    <h1 className="text-lg font-bold text-slate-900 mt-0.5">
                      {cartorioName}
                    </h1>
                    <div className="text-xs text-slate-700 mt-0.5">
                      Período: <strong>{schedule.days[0]?.short_date} a {schedule.days[5]?.short_date}</strong> · {schedule.cycle_step_label}
                    </div>
                  </div>
                  <div className="text-right text-[10px] text-slate-600 font-mono tabular-nums">
                    <div>Emitido em: {new Date().toLocaleDateString('pt-BR')} às {new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</div>
                    <div>Total de colaboradores: {activeEmployees.length}</div>
                  </div>
                </div>
                {schedule.days.some((d) => d.is_holiday) && (
                  <div className="mt-2 pt-2 border-t border-slate-200 text-xs text-sky-900 font-semibold">
                    Feriados / Serventia Fechada nesta semana:{' '}
                    {schedule.days
                      .filter((d) => d.is_holiday)
                      .map((d) => `${DAY_SHORT_NAMES[d.day_index]} (${d.short_date}) — ${d.holiday_name}`)
                      .join(' · ')}
                  </div>
                )}
              </div>

              <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Mural Semanal Completo ({schedule.days[0]?.short_date} a {schedule.days[5]?.short_date})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Clique em qualquer colaborador para abrir a visão individual de 6 semanas ou imprima o mural organizado em paisagem.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 no-print">
                  <div className="relative w-full sm:w-56">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filtrar nome no mural..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Imprimir
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto print-table-wrap">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="py-3 px-4 min-w-[200px]">Colaborador & Setor Titular</th>
                      <th className="py-3 px-3 min-w-[125px]">Assistência / Par</th>
                      {schedule.days.map((d) => (
                        <th
                          key={d.day_index}
                          className={`py-3 px-3 min-w-[130px] ${d.is_holiday ? 'bg-sky-50' : ''}`}
                        >
                          <div className="text-slate-900 font-bold">{DAY_SHORT_NAMES[d.day_index]}</div>
                          <div className="font-mono tabular-nums text-slate-500 font-normal">{d.short_date}</div>
                          {d.is_holiday && (
                            <div className="text-[10px] font-bold text-sky-800 mt-0.5 truncate" title={d.holiday_name || ''}>
                              FECHADO · {d.holiday_name}
                            </div>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {activeEmployees
                      .filter(
                        (e) =>
                          !searchQuery.trim() ||
                          e.name.toLowerCase().includes(searchQuery.toLowerCase())
                      )
                      .map((emp) => {
                        const priSector = sectorMap.get(emp.primary_sector_id);
                        const partner = emp.paired_employee_id
                          ? employeeMap.get(emp.paired_employee_id)
                          : null;

                        return (
                          <tr
                            key={emp.id}
                            onClick={() => {
                              setSelectedEmployeeId(emp.id);
                              onChangeViewMode('PESSOA');
                            }}
                            className="cursor-pointer hover:bg-slate-50/80 transition-colors"
                          >
                            <td className="py-2.5 px-4 align-top">
                              <div className="font-semibold text-slate-900">{emp.name}</div>
                              <div className="flex items-center gap-1.5 mt-1 text-[11px] text-slate-600">
                                <span
                                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                                  style={{ backgroundColor: priSector?.color_hex }}
                                />
                                <span className="font-medium">{priSector?.name}</span>
                              </div>
                              {emp.can_sign && (
                                <div className="text-[10px] font-semibold text-indigo-700 mt-0.5">
                                  Assina pelo setor
                                </div>
                              )}
                            </td>

                            <td className="py-2.5 px-3 align-top">
                              <div className="text-[11px] text-slate-600">
                                <span className="text-slate-400">Apoia: </span>
                                {emp.secondary_sector_ids.length > 0
                                  ? emp.secondary_sector_ids
                                      .map((sid) => sectorMap.get(sid)?.code)
                                      .join(' · ')
                                  : '—'}
                              </div>
                              {partner && (
                                <div className="text-[11px] text-slate-700 mt-1">
                                  <span className="text-slate-400">Par: </span>
                                  <span className="font-medium">{partner.name.split(' ')[0]}</span>
                                </div>
                              )}
                            </td>

                            {schedule.days.map((day) => {
                              const assign = schedule.assignments.find(
                                (a) => a.employee_id === emp.id && a.day_index === day.day_index
                              );
                              if (!assign) return <td key={day.day_index} className="py-2.5 px-2.5" />;

                              const targetSector = sectorMap.get(assign.assigned_sector_id);
                              const isHoliday = day.is_holiday || assign.status === 'FERIADO';
                              const isOff =
                                assign.status === 'FOLGA_CICLO' || assign.status === 'FOLGA_TROCADA';
                              const isVac = assign.status === 'FERIAS';

                              return (
                                <td key={day.day_index} className="py-2 px-2 align-top">
                                  {isHoliday ? (
                                    <div className="p-2 rounded-md bg-sky-50 border border-sky-200 text-sky-900">
                                      <div className="font-bold text-[11px]">FERIADO</div>
                                      <div className="text-[10px] text-sky-700 truncate">
                                        Serventia Fechada
                                      </div>
                                    </div>
                                  ) : isOff ? (
                                    <div className="p-2 rounded-md bg-slate-100 border border-slate-300 text-slate-800">
                                      <div className="font-bold text-[11px] text-slate-900">
                                        FOLGA
                                      </div>
                                      <div className="text-[10px] text-slate-500 mt-0.5">
                                        Próx: {DAY_SHORT_NAMES[((assign.cyclic_day_off + 1) % 6) as DayIndex]}
                                      </div>
                                    </div>
                                  ) : isVac ? (
                                    <div className="p-2 rounded-md bg-amber-50 border border-amber-300 text-amber-900">
                                      <div className="font-bold text-[11px]">FÉRIAS</div>
                                    </div>
                                  ) : assign.is_assistance ? (
                                    <div
                                      className="p-2 rounded-md border"
                                      style={{
                                        backgroundColor: `${targetSector?.color_hex}14`,
                                        borderColor: targetSector?.color_hex,
                                      }}
                                    >
                                      <div
                                        className="font-bold text-[11px]"
                                        style={{ color: targetSector?.color_hex }}
                                      >
                                        ASSISTÊNCIA → {targetSector?.code}
                                      </div>
                                      <div className="text-[11px] text-slate-800 font-medium truncate">
                                        {targetSector?.name}
                                      </div>
                                    </div>
                                  ) : (
                                    <div
                                      className="p-2 rounded-md border bg-white"
                                      style={{ borderColor: `${targetSector?.color_hex}55` }}
                                    >
                                      <div className="flex items-center gap-1.5">
                                        <span
                                          className="w-2 h-2 rounded-xs shrink-0"
                                          style={{ backgroundColor: targetSector?.color_hex }}
                                        />
                                        <span className="font-semibold text-[11px] text-slate-900 truncate">
                                          {targetSector?.name}
                                        </span>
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
          )}
        </>
      )}
    </div>
  );
};
