import React, { useState, useMemo, useRef } from 'react';
import {
  Sector,
  Employee,
  DAY_SHORT_NAMES,
  DayIndex,
} from '../types';
import {
  UserPlus,
  Edit3,
  Trash2,
  Lock,
  Check,
  Palette,
  Sparkles,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  X,
} from 'lucide-react';

interface TeamAndSectorsViewProps {
  sectors: Sector[];
  employees: Employee[];
  isAdminUnlocked: boolean;
  adminPassword: string;
  onRequireAuth: () => void;
  onRefresh: () => void;
  onGoToOrganizerAndRunAi: () => void;
}

const SECTOR_COLOR_PRESETS = [
  { label: 'Âmbar Procuração', hex: '#D97706', bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-300' },
  { label: 'Violeta Escrituras', hex: '#7C3AED', bg: 'bg-violet-50', text: 'text-violet-800', border: 'border-violet-300' },
  { label: 'Azul Balcão', hex: '#2563EB', bg: 'bg-blue-50', text: 'text-blue-800', border: 'border-blue-300' },
  { label: 'Teal Caixa', hex: '#0D9488', bg: 'bg-teal-50', text: 'text-teal-800', border: 'border-teal-300' },
  { label: 'Carmim Reg. Civil', hex: '#E11D48', bg: 'bg-rose-50', text: 'text-rose-800', border: 'border-rose-300' },
  { label: 'Verde Recepção', hex: '#059669', bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-300' },
  { label: 'Índigo Notarial', hex: '#4F46E5', bg: 'bg-indigo-50', text: 'text-indigo-800', border: 'border-indigo-300' },
  { label: 'Cobre', hex: '#C2410C', bg: 'bg-orange-50', text: 'text-orange-800', border: 'border-orange-300' },
];

export const TeamAndSectorsView: React.FC<TeamAndSectorsViewProps> = ({
  sectors,
  employees,
  isAdminUnlocked,
  adminPassword,
  onRequireAuth,
  onRefresh,
  onGoToOrganizerAndRunAi,
}) => {
  const sectorFormRef = useRef<HTMLDivElement>(null);

  // Employee Form State
  const [editingEmpId, setEditingEmpId] = useState<number | null>(null);
  const [empName, setEmpName] = useState('');
  const [empRole, setEmpRole] = useState('Escrevente');
  const [empPrimarySector, setEmpPrimarySector] = useState<number>(sectors[0]?.id || 1);
  const [empSecondarySectors, setEmpSecondarySectors] = useState<number[]>([]);
  const [empDayOffMode, setEmpDayOffMode] = useState<'AUTO' | DayIndex>('AUTO');
  const [empCanSign, setEmpCanSign] = useState<boolean>(false);
  const [empPairedId, setEmpPairedId] = useState<number | ''>('');
  const [empPairReason, setEmpPairReason] = useState('');
  const [empNotes, setEmpNotes] = useState('');

  // Sector Form State
  const [editingSectorId, setEditingSectorId] = useState<number | null>(null);
  const [secName, setSecName] = useState('');
  const [secCode, setSecCode] = useState('');
  const [secColorPreset, setSecColorPreset] = useState(SECTOR_COLOR_PRESETS[0]);
  const [secMinStaff, setSecMinStaff] = useState(1);
  const [secIdealStaff, setSecIdealStaff] = useState(2);
  const [secRequiresSigner, setSecRequiresSigner] = useState<boolean>(true);
  const [secDesc, setSecDesc] = useState('');

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s])), [sectors]);
  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const sortedEmployees = useMemo(
    () => [...employees].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })),
    [employees]
  );

  const toggleSecondarySector = (secId: number) => {
    if (secId === empPrimarySector) return;
    setEmpSecondarySectors((prev) =>
      prev.includes(secId) ? prev.filter((id) => id !== secId) : [...prev, secId]
    );
  };

  const moveSecondarySectorPriority = (secId: number, direction: -1 | 1) => {
    setEmpSecondarySectors((prev) => {
      const idx = prev.indexOf(secId);
      if (idx === -1) return prev;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const startEditEmployee = (emp: Employee) => {
    setEditingEmpId(emp.id);
    setEmpName(emp.name);
    setEmpRole(emp.role);
    setEmpPrimarySector(emp.primary_sector_id);
    setEmpSecondarySectors(emp.secondary_sector_ids.filter((id) => id !== emp.primary_sector_id));
    setEmpDayOffMode(emp.day_off_auto ? 'AUTO' : emp.base_day_off_index);
    setEmpCanSign(Boolean(emp.can_sign));
    setEmpPairedId(emp.paired_employee_id || '');
    setEmpPairReason(emp.pair_reason || '');
    setEmpNotes(emp.notes);
  };

  const resetEmpForm = () => {
    setEditingEmpId(null);
    setEmpName('');
    setEmpRole('Escrevente');
    setEmpPrimarySector(sectors[0]?.id || 1);
    setEmpSecondarySectors([]);
    setEmpDayOffMode('AUTO');
    setEmpCanSign(false);
    setEmpPairedId('');
    setEmpPairReason('');
    setEmpNotes('');
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    if (!empName.trim()) return;

    const isAutoDayOff = empDayOffMode === 'AUTO';
    const existingEmp = editingEmpId ? employeeMap.get(editingEmpId) : undefined;
    const payload = {
      name: empName.trim(),
      role: empCanSign ? 'Escrevente que Assina' : (empRole.trim() || 'Escrevente'),
      primary_sector_id: Number(empPrimarySector),
      secondary_sector_ids: empSecondarySectors.filter((sid) => sid !== Number(empPrimarySector)),
      day_off_auto: isAutoDayOff,
      base_day_off_index: isAutoDayOff ? (existingEmp?.base_day_off_index ?? 0) : Number(empDayOffMode),
      can_sign: empCanSign,
      paired_employee_id: empPairedId ? Number(empPairedId) : null,
      pair_reason: empPairReason,
      pair_mode: 'PREFERENCIAL',
      active: true,
      notes: empNotes,
      sync_pair_cycle: true,
    };

    const url = editingEmpId ? `/api/employees/${editingEmpId}` : '/api/employees';
    const method = editingEmpId ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-admin-password': adminPassword,
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json();
    if (res.ok) {
      setStatusMessage(
        editingEmpId
          ? `Colaborador "${empName}" atualizado com sucesso.`
          : `Colaborador "${empName}" cadastrado! Continue cadastrando a equipe ou clique em "Fazer Organização da Escala com IA".`
      );
      resetEmpForm();
      onRefresh();
    } else {
      setErrorMessage(data.error || 'Erro ao salvar colaborador.');
    }
  };

  const handleDeleteEmployee = async (emp: Employee) => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    const res = await fetch(`/api/employees/${emp.id}`, {
      method: 'DELETE',
      headers: { 'x-admin-password': adminPassword },
    });
    if (res.ok) {
      setStatusMessage(`Colaborador "${emp.name}" removido.`);
      onRefresh();
    }
  };

  const startEditSector = (sec: Sector) => {
    setEditingSectorId(sec.id);
    setSecName(sec.name);
    setSecCode(sec.code);
    const preset =
      SECTOR_COLOR_PRESETS.find((p) => p.hex.toLowerCase() === sec.color_hex.toLowerCase()) ||
      SECTOR_COLOR_PRESETS[0];
    setSecColorPreset(preset);
    setSecMinStaff(sec.min_daily_staff);
    setSecIdealStaff(sec.ideal_daily_staff);
    setSecRequiresSigner(Boolean(sec.requires_signer));
    setSecDesc(sec.description || '');
    setStatusMessage(`Editando o setor "${sec.name}". Altere os campos à direita e clique em "Salvar Alterações do Setor".`);
    sectorFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const resetSectorForm = () => {
    setEditingSectorId(null);
    setSecName('');
    setSecCode('');
    setSecColorPreset(SECTOR_COLOR_PRESETS[0]);
    setSecMinStaff(1);
    setSecIdealStaff(2);
    setSecRequiresSigner(true);
    setSecDesc('');
  };

  const handleSaveSector = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    if (!secName.trim() || !secCode.trim()) return;

    const payload = {
      name: secName.trim(),
      code: secCode.trim().toUpperCase().slice(0, 4),
      color_hex: secColorPreset.hex,
      color_bg: secColorPreset.bg,
      color_text: secColorPreset.text,
      color_border: secColorPreset.border,
      min_daily_staff: Number(secMinStaff),
      ideal_daily_staff: Number(secIdealStaff),
      requires_signer: secRequiresSigner,
      description: secDesc,
    };

    const url = editingSectorId ? `/api/sectors/${editingSectorId}` : '/api/sectors';
    const method = editingSectorId ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-admin-password': adminPassword,
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json();
    if (res.ok) {
      setStatusMessage(
        editingSectorId
          ? `Setor "${secName}" atualizado com sucesso!`
          : `Novo setor "${secName}" adicionado ao cartório!`
      );
      resetSectorForm();
      onRefresh();
    } else {
      setErrorMessage(data.error || 'Erro ao salvar setor.');
    }
  };

  const handleDeleteSector = async (sec: Sector) => {
    if (!isAdminUnlocked) {
      onRequireAuth();
      return;
    }
    const res = await fetch(`/api/sectors/${sec.id}`, {
      method: 'DELETE',
      headers: { 'x-admin-password': adminPassword },
    });
    const data = await res.json();
    if (res.ok) {
      setStatusMessage(`Setor "${sec.name}" removido.`);
      if (editingSectorId === sec.id) resetSectorForm();
      onRefresh();
    } else {
      setErrorMessage(data.error || 'Não foi possível excluir o setor.');
    }
  };

  return (
    <div className="space-y-8">
      {statusMessage && (
        <div className="bg-slate-900 text-white px-5 py-3.5 rounded-xl flex items-center justify-between text-xs font-medium">
          <span>{statusMessage}</span>
          <button onClick={() => setStatusMessage(null)} className="text-slate-300 hover:text-white underline ml-4">
            Fechar
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="bg-rose-50 border border-rose-300 text-rose-900 px-5 py-3.5 rounded-xl flex items-center justify-between text-xs font-medium">
          <span>{errorMessage}</span>
          <button onClick={() => setErrorMessage(null)} className="text-rose-700 hover:text-rose-950 underline ml-4">
            Fechar
          </button>
        </div>
      )}

      {/* Banner for First AI Organization after registering people */}
      <div className="bg-white border border-slate-300 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-slate-500">
            Passo a Passo do Administrador · Equipe Cadastrada: <strong className="text-slate-900 font-mono tabular-nums">{employees.length} pessoa(s)</strong>
          </div>
          <h2 className="text-base font-bold text-slate-900">
            Cadastre as pessoas abaixo e faça a 1ª Organização Automática com Ajuda da IA
          </h2>
          <p className="text-xs text-slate-600">
            Ao cadastrar cada pessoa, informe o setor principal, em quais outros setores ela pode dar assistência e se deseja folgar junto com outro colega. Depois, a IA distribui as folgas de Segunda a Sábado sem desfalcar nenhum setor.
          </p>
        </div>

        <button
          onClick={onGoToOrganizerAndRunAi}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-4 h-4" />
          Fazer Organização da Escala com IA
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Top Grid: Employee Registration Form + Sector Editor Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Employee Registration & Cross-Sector Competence Form (7 cols) */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>Cadastro de Pessoas do Cartório</span>
                <span aria-hidden="true">·</span>
                <span>Setor Principal + Assistência + Dupla</span>
              </div>
              <h2 className="text-lg font-bold text-slate-900 mt-1">
                {editingEmpId ? `Editando: ${empName}` : '1. Cadastrar Pessoa na Equipe'}
              </h2>
            </div>
            {editingEmpId && (
              <button
                onClick={resetEmpForm}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Cancelar Edição
              </button>
            )}
          </div>

          <form onSubmit={handleSaveEmployee} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nome da Pessoa
                </label>
                <input
                  type="text"
                  required
                  value={empName}
                  onChange={(e) => setEmpName(e.target.value)}
                  placeholder="Digite o nome do colaborador..."
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Setor Principal onde Trabalha
                </label>
                <select
                  value={empPrimarySector}
                  onChange={(e) => {
                    const nextId = Number(e.target.value);
                    setEmpPrimarySector(nextId);
                    setEmpSecondarySectors((prev) => prev.filter((id) => id !== nextId));
                  }}
                  className="w-full px-3 py-2 text-sm font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                >
                  {sectors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Secondary Assistance Sectors Multi-Select with Priority Order */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Setores de Auxílio e Ordem de Prioridade na Ajuda
                </label>
                <span className="text-[11px] text-slate-500">
                  Clique nos setores na ordem de prioridade (1ª Ajuda, 2ª Ajuda, 3ª Ajuda...)
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {sectors.map((sec) => {
                  const isPrimary = sec.id === Number(empPrimarySector);
                  const priorityIndex = empSecondarySectors.indexOf(sec.id);
                  const isSelected = priorityIndex !== -1;
                  return (
                    <button
                      type="button"
                      key={sec.id}
                      disabled={isPrimary}
                      onClick={() => toggleSecondarySector(sec.id)}
                      className={`px-3 py-2 rounded-lg border text-left text-xs transition-all flex items-center justify-between gap-2 ${
                        isPrimary
                          ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                          : isSelected
                          ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: sec.color_hex }}
                        />
                        <span className="truncate">{sec.name}</span>
                      </span>
                      {isPrimary ? (
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">Titular</span>
                      ) : isSelected ? (
                        <span className="text-[10px] font-mono tabular-nums font-bold text-amber-300 shrink-0">
                          {priorityIndex + 1}ª Ajuda
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {/* Explicit Reorderable Priority Queue Box */}
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/90 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-900">
                    Ordem de Prioridade Definida — Titular:{' '}
                    <span className="underline decoration-slate-400">
                      {sectorMap.get(Number(empPrimarySector))?.name || 'Setor'}
                    </span>
                  </div>
                  {empSecondarySectors.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setEmpSecondarySectors([])}
                      className="text-[11px] font-medium text-slate-500 hover:text-rose-700 underline"
                    >
                      Limpar setores de ajuda
                    </button>
                  )}
                </div>

                {empSecondarySectors.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    Nenhum setor de auxílio selecionado. Clique nos botões acima para definir a 1ª Ajuda, 2ª Ajuda, 3ª Ajuda, etc.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {empSecondarySectors.map((secId, idx) => {
                      const sec = sectorMap.get(secId);
                      if (!sec) return null;
                      return (
                        <div
                          key={secId}
                          className="flex items-center justify-between gap-2 px-3 py-1.5 bg-white border border-slate-200 rounded-md text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono tabular-nums font-bold text-slate-900">
                              {idx + 1}ª Ajuda:
                            </span>
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: sec.color_hex }}
                            />
                            <span className="font-semibold text-slate-900 truncate">{sec.name}</span>
                            <span className="font-mono text-[11px] text-slate-500">({sec.code})</span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveSecondarySectorPriority(secId, -1)}
                              title="Subir prioridade"
                              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent rounded"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === empSecondarySectors.length - 1}
                              onClick={() => moveSecondarySectorPriority(secId, 1)}
                              title="Descer prioridade"
                              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent rounded"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleSecondarySector(secId)}
                              title="Remover setor de ajuda"
                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Signing Authority Toggle */}
            <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50/80 cursor-pointer hover:border-slate-300 transition-colors">
              <input
                type="checkbox"
                checked={empCanSign}
                onChange={(e) => setEmpCanSign(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Escrevente que assina pelo setor (Responsável por Assinatura)
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Marque se esta pessoa pode assinar atos pelo setor. A IA e a escala garantem pelo menos 1 escrevente que assina por dia em cada setor que exige assinatura.
                </div>
              </div>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Dia Inicial de Folga no Ciclo
                </label>
                <select
                  value={empDayOffMode}
                  onChange={(e) =>
                    setEmpDayOffMode(e.target.value === 'AUTO' ? 'AUTO' : (Number(e.target.value) as DayIndex))
                  }
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                >
                  <option value="AUTO">Deixar a IA definir automaticamente (Recomendado)</option>
                  {([0, 1, 2, 3, 4, 5] as DayIndex[]).map((d) => (
                    <option key={d} value={d}>
                      Fixar início em: {DAY_SHORT_NAMES[d]} (Ciclo Seg→Sáb)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Folgar em Conjunto com (Opcional)
                </label>
                <select
                  value={empPairedId}
                  onChange={(e) => setEmpPairedId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                >
                  <option value="">Sem preferência de dupla</option>
                  {sortedEmployees
                    .filter((e) => e.id !== editingEmpId)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} ({sectorMap.get(e.primary_sector_id)?.name})
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
            >
              <UserPlus className="w-4 h-4" />
              {editingEmpId ? 'Salvar Alterações da Pessoa' : 'Cadastrar Pessoa no Cartório'}
            </button>
          </form>
        </div>

        {/* Sector Configuration & Colors Form (5 cols) */}
        <div
          ref={sectorFormRef}
          className={`lg:col-span-5 bg-white border rounded-xl p-6 flex flex-col justify-between space-y-5 transition-all ${
            editingSectorId ? 'border-slate-900 ring-2 ring-slate-900' : 'border-slate-200'
          }`}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span>Setores do Cartório</span>
                  <span aria-hidden="true">·</span>
                  <span>Cores & Efetivo Mínimo</span>
                </div>
                <h2 className="text-lg font-bold text-slate-900 mt-1">
                  {editingSectorId ? `Editando Setor: ${secName}` : '2. Editar ou Criar Setor'}
                </h2>
              </div>
              {editingSectorId && (
                <button
                  type="button"
                  onClick={resetSectorForm}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Cancelar / Novo Setor
                </button>
              )}
            </div>

            <form onSubmit={handleSaveSector} className="space-y-3.5">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nome do Setor
                  </label>
                  <input
                    type="text"
                    required
                    value={secName}
                    onChange={(e) => setSecName(e.target.value)}
                    placeholder="Ex: Procuração"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Sigla
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    value={secCode}
                    onChange={(e) => setSecCode(e.target.value.toUpperCase())}
                    placeholder="PRO"
                    className="w-full px-3 py-2 text-sm font-mono uppercase bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Cor do Setor para Visualização Rápida
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {SECTOR_COLOR_PRESETS.map((preset) => (
                    <button
                      type="button"
                      key={preset.hex}
                      onClick={() => setSecColorPreset(preset)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-1.5 ${
                        secColorPreset.hex.toLowerCase() === preset.hex.toLowerCase()
                          ? 'border-slate-900 ring-1 ring-slate-900 font-semibold bg-slate-50'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-xs shrink-0"
                        style={{ backgroundColor: preset.hex }}
                      />
                      <span className="truncate text-[11px]">{preset.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mínimo de Pessoas/Dia
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={secMinStaff}
                    onChange={(e) => setSecMinStaff(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ideal de Pessoas/Dia
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={secIdealStaff}
                    onChange={(e) => setSecIdealStaff(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={secRequiresSigner}
                  onChange={(e) => setSecRequiresSigner(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span className="text-xs text-slate-800">
                  <strong>Exige pelo menos 1 escrevente que assina por dia</strong>
                </span>
              </label>

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                <Palette className="w-4 h-4" />
                {editingSectorId ? 'Salvar Alterações do Setor' : 'Adicionar Novo Setor'}
              </button>
            </form>
          </div>

          {/* Pre-registered Sectors List with Explicit Editar & Excluir buttons */}
          <div className="pt-3 border-t border-slate-200 space-y-2">
            <div className="text-xs font-bold text-slate-800">
              Setores Cadastrados ({sectors.length}) — Clique em "Editar" para Modificar
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {sectors.map((s) => (
                <div
                  key={s.id}
                  className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 text-xs ${
                    editingSectorId === s.id
                      ? 'border-slate-900 bg-slate-100'
                      : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <span
                      className="w-3.5 h-3.5 rounded-xs shrink-0"
                      style={{ backgroundColor: s.color_hex }}
                    />
                    <span className="font-bold text-slate-900">{s.name}</span>
                    <span className="font-mono text-[11px] text-slate-500">({s.code})</span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500">
                      · Mín: {s.min_daily_staff}
                    </span>
                    {s.requires_signer && (
                      <span className="text-[11px] font-semibold text-indigo-700">
                        · Exige Assinatura
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEditSector(s)}
                      className="px-2.5 py-1 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-md"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSector(s)}
                      title="Excluir setor"
                      className="p-1 text-slate-400 hover:text-rose-600 rounded-md"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Employee Directory Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Pessoas Cadastradas no Cartório ({sortedEmployees.length})
            </h2>
            <p className="text-xs text-slate-500">
              Listagem em ordem alfabética (A–Z) com setor titular, ordem de prioridade nos setores de auxílio e duplas de folga.
            </p>
          </div>
        </div>

        {sortedEmployees.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Nenhuma pessoa cadastrada ainda. Utilize o formulário "1. Cadastrar Pessoa na Equipe" acima para adicionar os colaboradores do cartório.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4">Nome da Pessoa (A–Z)</th>
                  <th className="py-3 px-4">Setor Principal (Titular)</th>
                  <th className="py-3 px-4">Setores de Auxílio (Ordem de Prioridade)</th>
                  <th className="py-3 px-4">Dia Base no Ciclo</th>
                  <th className="py-3 px-4">Folga Conjunta</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {sortedEmployees.map((emp) => {
                  const priSec = sectorMap.get(emp.primary_sector_id);
                  const partner = emp.paired_employee_id ? employeeMap.get(emp.paired_employee_id) : null;
                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{emp.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {emp.can_sign ? (
                            <span className="font-semibold text-indigo-700">Assina pelo setor</span>
                          ) : (
                            <span>Apoio / Escrevente</span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-3 h-3 rounded-xs shrink-0"
                            style={{ backgroundColor: priSec?.color_hex }}
                          />
                          <span className="font-semibold text-slate-900">{priSec?.name}</span>
                          <span className="text-slate-500 font-mono">({priSec?.code})</span>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {emp.secondary_sector_ids.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            {emp.secondary_sector_ids.map((sid, idx) => {
                              const s = sectorMap.get(sid);
                              if (!s) return null;
                              return (
                                <React.Fragment key={sid}>
                                  {idx > 0 && (
                                    <span className="text-slate-300" aria-hidden="true">
                                      →
                                    </span>
                                  )}
                                  <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                                    <strong className="font-mono tabular-nums text-slate-900">
                                      {idx + 1}º
                                    </strong>
                                    <span
                                      className="w-2 h-2 rounded-xs shrink-0"
                                      style={{ backgroundColor: s.color_hex }}
                                    />
                                    <span>{s.name}</span>
                                  </span>
                                </React.Fragment>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-slate-400">Somente setor titular</span>
                        )}
                      </td>

                      <td className="py-3 px-4 font-medium text-slate-800">
                        {emp.day_off_auto ? (
                          <div>
                            <div className="font-semibold text-slate-900">{DAY_SHORT_NAMES[emp.base_day_off_index]}</div>
                            <div className="text-[10px] text-slate-500">Definido pela IA</div>
                          </div>
                        ) : (
                          <div>
                            <div className="font-semibold text-slate-900">{DAY_SHORT_NAMES[emp.base_day_off_index]}</div>
                            <div className="text-[10px] text-slate-500">Fixado manualmente</div>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {partner ? (
                          <span className="font-semibold text-slate-900">{partner.name}</span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            onClick={() => startEditEmployee(emp)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                          >
                            Editar
                          </button>
                          <button
                            onClick={() => handleDeleteEmployee(emp)}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded-md transition-colors"
                            title="Excluir colaborador"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
