import React, { useState, useEffect, useCallback } from 'react';
import {
  Sector,
  Employee,
  Vacation,
  Holiday,
  SwapLog,
  WeekScheduleResponse,
} from './types';
import { AdminWeeklyBoard } from './components/AdminWeeklyBoard';
import { EmployeePortalView, PublicViewMode } from './components/EmployeePortalView';
import { VacationsAndIdeasView } from './components/VacationsAndIdeasView';
import { TeamAndSectorsView } from './components/TeamAndSectorsView';
import { ReportsAndSwapsView } from './components/ReportsAndSwapsView';
import {
  Lock,
  KeyRound,
  X,
  Download,
  Upload,
  Database,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';

type ActiveTab =
  | 'PORTAL_COLABORADOR'
  | 'EQUIPE_E_SETORES'
  | 'QUADRO_GESTAO'
  | 'FERIAS_E_DUPLAS'
  | 'RELATORIOS_E_TROCAS';

export default function App() {
  // Default view on app entry is ALWAYS the public consultation portal (Escala do Dia / Pessoa / Setor)
  const [activeTab, setActiveTab] = useState<ActiveTab>('PORTAL_COLABORADOR');
  const [publicViewMode, setPublicViewMode] = useState<PublicViewMode>('DIA');

  const [weekStart, setWeekStart] = useState<string>('2026-11-23');
  const [cartorioName, setCartorioName] = useState<string>('Tabelionato e Registro Civil');
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [vacations, setVacations] = useState<Vacation[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [swapLogs, setSwapLogs] = useState<SwapLog[]>([]);
  const [schedule, setSchedule] = useState<WeekScheduleResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Admin Password Protection State
  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(false);
  const [adminPassword, setAdminPassword] = useState<string>('');
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [authError, setAuthError] = useState<string | null>(null);

  // Settings & Backup Modal (Change Password / Cartório Name / DB Backup & Restore)
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [settingsModalTab, setSettingsModalTab] = useState<'BACKUP' | 'CONFIG'>('BACKUP');
  const [newCartorioName, setNewCartorioName] = useState<string>('');
  const [newPasswordInput, setNewPasswordInput] = useState<string>('');
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);

  // Backup & Restore State
  const [backupBusy, setBackupBusy] = useState<boolean>(false);
  const [backupFeedback, setBackupFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pendingRestoreFileName, setPendingRestoreFileName] = useState<string | null>(null);
  const [pendingRestorePayload, setPendingRestorePayload] = useState<any | null>(null);

  // Gemini AI State
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiReport, setAiReport] = useState<any | null>(null);

  const fetchBootstrapData = useCallback(async (targetWeek?: string) => {
    try {
      const wk = targetWeek || weekStart;
      const res = await fetch(`/api/bootstrap?week_start=${encodeURIComponent(wk)}`);
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          'O servidor da API (Express/SQLite) não respondeu em /api/bootstrap — o endereço está servindo apenas os arquivos estáticos (HTML). Na VPS, inicie a aplicação pelo servidor Node (NODE_ENV=production npm start) em vez de servir apenas a pasta dist/ ou vite preview.'
        );
      }
      if (!res.ok) throw new Error('Falha ao carregar dados do banco SQLite.');
      const data = await res.json();
      setCartorioName(data.cartorio_name);
      setNewCartorioName(data.cartorio_name);
      setSectors(data.sectors || []);
      setEmployees(data.employees || []);
      setVacations(data.vacations || []);
      setHolidays(data.holidays || []);
      setSwapLogs(data.swap_logs || []);
      setSchedule(data.schedule || null);
      setErrorMsg(null);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  }, [weekStart]);

  useEffect(() => {
    fetchBootstrapData(weekStart);
  }, [weekStart, fetchBootstrapData]);

  const handleVerifyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = await res.json();
      if (res.ok && data.authenticated) {
        setIsAdminUnlocked(true);
        setAdminPassword(passwordInput);
        setShowAuthModal(false);
        setPasswordInput('');
        // When unlocking admin mode, direct to Equipe & Setores if no employees exist yet, or Organização da Escala
        if (employees.length === 0) {
          setActiveTab('EQUIPE_E_SETORES');
        } else {
          setActiveTab('QUADRO_GESTAO');
        }
      } else {
        setAuthError(data.error || 'Senha inválida.');
      }
    } catch (_err: any) {
      setAuthError('Erro ao verificar senha.');
    }
  };

  const handleRunAiDistribution = async (customGoal?: string) => {
    if (!isAdminUnlocked) {
      setShowAuthModal(true);
      return;
    }
    setAiLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/ai/optimize-schedule', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          week_start: weekStart,
          apply_changes: true,
          custom_goal: customGoal,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao executar distribuição por IA.');
      }
      setAiReport(data.ai_result);
      if (data.employees) {
        setEmployees(data.employees);
      }
      if (data.schedule) {
        setSchedule(data.schedule);
      } else {
        await fetchBootstrapData(weekStart);
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setAiLoading(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify({
          cartorio_name: newCartorioName,
          new_password: newPasswordInput || undefined,
        }),
      });
      if (res.ok) {
        if (newPasswordInput && newPasswordInput.trim().length >= 4) {
          setAdminPassword(newPasswordInput.trim());
        }
        setCartorioName(newCartorioName);
        setNewPasswordInput('');
        setSettingsMsg('Configurações e senha de organização atualizadas!');
        setTimeout(() => {
          setSettingsMsg(null);
          setShowSettingsModal(false);
        }, 1400);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDownloadBackup = async () => {
    setBackupBusy(true);
    setBackupFeedback(null);
    try {
      const res = await fetch('/api/admin/backup', {
        method: 'GET',
        headers: {
          'x-admin-password': adminPassword,
        },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Não foi possível gerar o backup.');
      }
      const backupObj = await res.json();
      const jsonString = JSON.stringify(backupObj, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const now = new Date();
      const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup_escala_cartorio_${dateStamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setBackupFeedback({
        type: 'success',
        text: `Backup baixado com sucesso (${backupObj.counts?.sectors ?? 0} setores, ${backupObj.counts?.employees ?? 0} colaboradores, ${backupObj.counts?.vacations ?? 0} férias).`,
      });
    } catch (err: any) {
      setBackupFeedback({ type: 'error', text: err.message || 'Erro ao exportar backup.' });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleSelectRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    setBackupFeedback(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 4.5 * 1024 * 1024) {
      setBackupFeedback({ type: 'error', text: 'Arquivo muito grande. Selecione um backup de até 4,5 MB.' });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        if (!parsed || parsed.app !== 'EscalaTabelionato' || !parsed.data || !Array.isArray(parsed.data.sectors)) {
          throw new Error('Este arquivo não é um backup válido do EscalaTabelionato.');
        }
        setPendingRestoreFileName(file.name);
        setPendingRestorePayload(parsed);
      } catch (err: any) {
        setPendingRestoreFileName(null);
        setPendingRestorePayload(null);
        setBackupFeedback({
          type: 'error',
          text: err.message || 'Arquivo JSON inválido ou corrompido.',
        });
      }
    };
    reader.onerror = () => {
      setBackupFeedback({ type: 'error', text: 'Falha ao ler o arquivo selecionado.' });
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestorePayload) return;
    setBackupBusy(true);
    setBackupFeedback(null);
    try {
      const res = await fetch('/api/admin/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPassword,
        },
        body: JSON.stringify(pendingRestorePayload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao restaurar banco de dados.');
      }

      setPendingRestoreFileName(null);
      setPendingRestorePayload(null);
      setAiReport(null);
      await fetchBootstrapData(weekStart);

      const c = data.restored_counts;
      setBackupFeedback({
        type: 'success',
        text: `Banco de dados recuperado com sucesso! Restaurados: ${c.sectors} setores, ${c.employees} colaboradores, ${c.vacations} férias, ${c.schedule_overrides} ajustes e ${c.swap_logs} trocas.`,
      });
    } catch (err: any) {
      setBackupFeedback({ type: 'error', text: err.message || 'Falha ao restaurar o backup.' });
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* Top Bar Contract: Strictly 1 row, 3 zones separated by gap-8 */}
      <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-8 no-print">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#escala"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('PORTAL_COLABORADOR');
            setPublicViewMode('DIA');
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 font-display"
        >
          EscalaTabelionato
        </a>

        {/* Zone 2: Navigation links (Public links before login; Admin functions unlocked after password) */}
        {!isAdminUnlocked ? (
          <nav className="flex items-center gap-6 text-sm font-medium text-slate-600 overflow-x-auto">
            <button
              onClick={() => {
                setActiveTab('PORTAL_COLABORADOR');
                setPublicViewMode('DIA');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                publicViewMode === 'DIA'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Escala do Dia
            </button>
            <button
              onClick={() => {
                setActiveTab('PORTAL_COLABORADOR');
                setPublicViewMode('PESSOA');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                publicViewMode === 'PESSOA'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Por Pessoa Específica
            </button>
            <button
              onClick={() => {
                setActiveTab('PORTAL_COLABORADOR');
                setPublicViewMode('SETOR');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                publicViewMode === 'SETOR'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Por Setor por Dia
            </button>
            <button
              onClick={() => {
                setActiveTab('PORTAL_COLABORADOR');
                setPublicViewMode('SEMANA');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                publicViewMode === 'SEMANA'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Mural da Semana
            </button>
          </nav>
        ) : (
          <nav className="flex items-center gap-6 text-sm font-medium text-slate-600 overflow-x-auto">
            <button
              onClick={() => setActiveTab('EQUIPE_E_SETORES')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'EQUIPE_E_SETORES'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Cadastro: Pessoas & Setores
            </button>
            <button
              onClick={() => setActiveTab('QUADRO_GESTAO')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'QUADRO_GESTAO'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Montar Escala
            </button>
            <button
              onClick={() => setActiveTab('FERIAS_E_DUPLAS')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'FERIAS_E_DUPLAS'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Férias, Feriados & Duplas
            </button>
            <button
              onClick={() => setActiveTab('RELATORIOS_E_TROCAS')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'RELATORIOS_E_TROCAS'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Relatórios & Trocas
            </button>
            <button
              onClick={() => setActiveTab('PORTAL_COLABORADOR')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'PORTAL_COLABORADOR'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Visão Pública
            </button>
          </nav>
        )}

        {/* Zone 3: 1 Primary Action Button */}
        <div className="flex items-center gap-3 shrink-0">
          {isAdminUnlocked ? (
            <button
              onClick={() => {
                setBackupFeedback(null);
                setPendingRestoreFileName(null);
                setPendingRestorePayload(null);
                setSettingsModalTab('BACKUP');
                setShowSettingsModal(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Database className="w-3.5 h-3.5" />
              Backup & Config.
            </button>
          ) : (
            <button
              onClick={() => setShowAuthModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
              Acesso Administrador
            </button>
          )}
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6 space-y-6">
        {errorMsg && (
          <div className="bg-rose-50 border border-rose-300 text-rose-900 px-5 py-3.5 rounded-xl flex items-center justify-between text-xs font-medium">
            <span>{errorMsg}</span>
            <button
              onClick={() => setErrorMsg(null)}
              className="text-rose-700 hover:text-rose-950 underline ml-4"
            >
              Fechar
            </button>
          </div>
        )}

        {loading || !schedule ? (
          <div className="space-y-4">
            <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
            <div className="h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
          </div>
        ) : !isAdminUnlocked || activeTab === 'PORTAL_COLABORADOR' ? (
          <EmployeePortalView
            cartorioName={cartorioName}
            sectors={sectors}
            employees={employees}
            vacations={vacations}
            schedule={schedule}
            viewMode={publicViewMode}
            onChangeViewMode={setPublicViewMode}
            onChangeWeek={(wk) => setWeekStart(wk)}
            onOpenAdminLogin={() => setShowAuthModal(true)}
            isAdminUnlocked={isAdminUnlocked}
            onGoToRegisterTeam={() => setActiveTab('EQUIPE_E_SETORES')}
          />
        ) : (
          <>
            {activeTab === 'EQUIPE_E_SETORES' && (
              <TeamAndSectorsView
                sectors={sectors}
                employees={employees}
                isAdminUnlocked={isAdminUnlocked}
                adminPassword={adminPassword}
                onRequireAuth={() => setShowAuthModal(true)}
                onRefresh={() => fetchBootstrapData(weekStart)}
                onGoToOrganizerAndRunAi={() => {
                  setActiveTab('QUADRO_GESTAO');
                  if (employees.length > 0) {
                    handleRunAiDistribution(
                      'Fazer a primeira organização completa da equipe: definir os dias base de folga (Segunda a Sábado) para garantir pelo menos 1 escrevente que assina por dia em cada setor que exige assinatura, manter as duplas juntas e alocar assistências intersetoriais.'
                    );
                  }
                }}
              />
            )}

            {activeTab === 'QUADRO_GESTAO' && (
              <AdminWeeklyBoard
                cartorioName={cartorioName}
                sectors={sectors}
                employees={employees}
                schedule={schedule}
                isAdminUnlocked={isAdminUnlocked}
                adminPassword={adminPassword}
                aiLoading={aiLoading}
                aiReport={aiReport}
                onChangeWeek={(wk) => setWeekStart(wk)}
                onRunAiDistribution={handleRunAiDistribution}
                onRequireAuth={() => setShowAuthModal(true)}
                onRefresh={() => fetchBootstrapData(weekStart)}
              />
            )}

            {activeTab === 'FERIAS_E_DUPLAS' && (
              <VacationsAndIdeasView
                sectors={sectors}
                employees={employees}
                vacations={vacations}
                holidays={holidays}
                schedule={schedule}
                isAdminUnlocked={isAdminUnlocked}
                adminPassword={adminPassword}
                onRequireAuth={() => setShowAuthModal(true)}
                onRefresh={() => fetchBootstrapData(weekStart)}
              />
            )}

            {activeTab === 'RELATORIOS_E_TROCAS' && (
              <ReportsAndSwapsView
                sectors={sectors}
                employees={employees}
                schedule={schedule}
                swapLogs={swapLogs}
                isAdminUnlocked={isAdminUnlocked}
                adminPassword={adminPassword}
                onRequireAuth={() => setShowAuthModal(true)}
                onRefresh={() => fetchBootstrapData(weekStart)}
              />
            )}
          </>
        )}
      </main>

      {/* Clean Quiet Footer */}
      <footer className="bg-white border-t border-slate-200 px-6 py-4 text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-2 no-print">
        <div>
          {cartorioName} · Setores: Procuração, Escrituras, Balcão, Caixa, Registro Civil e Recepção
        </div>
        <div className="flex items-center gap-3">
          {isAdminUnlocked ? (
            <>
              <button
                onClick={() => {
                  setBackupFeedback(null);
                  setSettingsModalTab('BACKUP');
                  setShowSettingsModal(true);
                }}
                className="hover:text-slate-900 font-medium underline"
              >
                Backup / Recuperar BD
              </button>
              <span aria-hidden="true">·</span>
              <button
                onClick={() => setActiveTab('PORTAL_COLABORADOR')}
                className="hover:text-slate-900 underline"
              >
                Ver Tela Pública dos Funcionários
              </button>
              <span aria-hidden="true">·</span>
              <button
                onClick={() => {
                  setIsAdminUnlocked(false);
                  setAdminPassword('');
                  setActiveTab('PORTAL_COLABORADOR');
                }}
                className="text-rose-700 hover:text-rose-900 font-medium underline"
              >
                Sair do Modo Administrador
              </button>
            </>
          ) : (
            <button
              onClick={() => setShowAuthModal(true)}
              className="hover:text-slate-900 underline"
            >
              Entrar como Administrador (Senha)
            </button>
          )}
        </div>
      </footer>

      {/* Admin Password Unlock Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-5 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div className="text-xs text-slate-500">Área Restrita de Gestão</div>
                <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                  Acesso do Administrador
                </h3>
              </div>
              <button
                onClick={() => {
                  setShowAuthModal(false);
                  setAuthError(null);
                }}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleVerifyPassword} className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Digite a senha do administrador para liberar o cadastro de pessoas, edição de setores, lançamento de férias, duplas e organização por IA.
              </p>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Senha do Administrador (Padrão: <code className="font-mono font-bold">1234</code>)
                </label>
                <input
                  type="password"
                  autoFocus
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Digite a senha (ex: 1234)"
                  className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
                {authError && (
                  <p className="text-xs font-medium text-rose-600 mt-1.5">{authError}</p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAuthModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Voltar à Consulta
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Entrar no Painel Admin
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Settings & Database Backup/Restore Modal */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6 space-y-5 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div className="text-xs text-slate-500">Administração e Segurança dos Dados</div>
                <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                  Backup do Banco de Dados & Configurações
                </h3>
              </div>
              <button
                onClick={() => setShowSettingsModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Section Switcher */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setSettingsModalTab('BACKUP')}
                className={`flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-colors ${
                  settingsModalTab === 'BACKUP'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Backup & Recuperar BD
              </button>
              <button
                type="button"
                onClick={() => setSettingsModalTab('CONFIG')}
                className={`flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-colors ${
                  settingsModalTab === 'CONFIG'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Cartório & Senha Admin
              </button>
            </div>

            {settingsModalTab === 'BACKUP' ? (
              <div className="space-y-5">
                {backupFeedback && (
                  <div
                    className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
                      backupFeedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                        : 'bg-rose-50 border-rose-300 text-rose-950'
                    }`}
                  >
                    {backupFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                    )}
                    <span className="leading-relaxed">{backupFeedback.text}</span>
                  </div>
                )}

                {/* 1. Export Backup Card */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      1. Fazer Backup do Banco de Dados Local (SQLite)
                    </div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Salve uma cópia completa com todos os setores, colaboradores, escreventes que assinam, duplas, férias, ajustes da escala e histórico de trocas em um arquivo seguro no seu computador.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-slate-600">
                    <span>Setores: <strong className="text-slate-900">{sectors.length}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Pessoas: <strong className="text-slate-900">{employees.length}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Férias: <strong className="text-slate-900">{vacations.length}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Feriados: <strong className="text-slate-900">{holidays.length}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Trocas: <strong className="text-slate-900">{swapLogs.length}</strong></span>
                  </div>

                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={handleDownloadBackup}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    {backupBusy ? 'Gerando Backup...' : 'Baixar Arquivo de Backup (.json)'}
                  </button>
                </div>

                {/* 2. Restore Backup Card */}
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      2. Recuperar Banco de Dados (Restaurar Backup)
                    </div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Selecione um arquivo <code className="font-mono">.json</code> salvo anteriormente para restaurar toda a base de dados do cartório. Sua senha atual de administrador é mantida.
                    </p>
                  </div>

                  {!pendingRestorePayload ? (
                    <label className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg cursor-pointer transition-colors">
                      <Upload className="w-4 h-4" />
                      Selecionar Arquivo de Backup (.json) para Recuperar
                      <input
                        type="file"
                        accept=".json,application/json"
                        onChange={handleSelectRestoreFile}
                        className="hidden"
                      />
                    </label>
                  ) : (
                    <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 space-y-3 text-xs">
                      <div className="font-bold text-amber-950">
                        Confirmar Recuperação do Arquivo: {pendingRestoreFileName}
                      </div>
                      <div className="text-amber-900 space-y-1">
                        <div>
                          Data do backup:{' '}
                          <strong className="font-mono tabular-nums">
                            {pendingRestorePayload.exported_at
                              ? new Date(pendingRestorePayload.exported_at).toLocaleString('pt-BR')
                              : 'Não informada'}
                          </strong>
                        </div>
                        <div className="font-mono tabular-nums">
                          Conteúdo: {pendingRestorePayload.data?.sectors?.length ?? 0} setores ·{' '}
                          {pendingRestorePayload.data?.employees?.length ?? 0} pessoas ·{' '}
                          {pendingRestorePayload.data?.vacations?.length ?? 0} férias ·{' '}
                          {pendingRestorePayload.data?.schedule_overrides?.length ?? 0} ajustes
                        </div>
                        <p className="text-[11px] pt-1 font-medium">
                          Atenção: os dados atuais serão substituídos pelos dados deste backup em uma operação segura.
                        </p>
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={backupBusy}
                          onClick={() => {
                            setPendingRestoreFileName(null);
                            setPendingRestorePayload(null);
                          }}
                          className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={backupBusy}
                          onClick={handleConfirmRestore}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-60 rounded-lg"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {backupBusy ? 'Restaurando...' : 'Confirmar e Recuperar BD'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAdminUnlocked(false);
                      setAdminPassword('');
                      setShowSettingsModal(false);
                      setActiveTab('PORTAL_COLABORADOR');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Sair do Modo Admin
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowSettingsModal(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nome do Cartório / Serventia
                  </label>
                  <input
                    type="text"
                    required
                    value={newCartorioName}
                    onChange={(e) => setNewCartorioName(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Alterar Senha de Administrador (Deixe em branco para manter a atual)
                  </label>
                  <input
                    type="password"
                    value={newPasswordInput}
                    onChange={(e) => setNewPasswordInput(e.target.value)}
                    placeholder="Nova senha (mínimo 4 caracteres)"
                    className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>

                {settingsMsg && (
                  <p className="text-xs font-semibold text-emerald-700">{settingsMsg}</p>
                )}

                <div className="flex items-center justify-between pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAdminUnlocked(false);
                      setAdminPassword('');
                      setShowSettingsModal(false);
                      setActiveTab('PORTAL_COLABORADOR');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Sair do Modo Admin
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSettingsModal(false)}
                      className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                    >
                      Fechar
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                    >
                      Salvar
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
