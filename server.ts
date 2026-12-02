import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import Database from 'better-sqlite3';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const serverDir = path.dirname(fileURLToPath(import.meta.url));
const isCompiledServer = Boolean(process.argv[1]?.endsWith('server.js'));
const isProdRuntime = process.env.NODE_ENV === 'production' || isCompiledServer;
const persistentSiblingDir = path.resolve(serverDir, '..', 'escala-ia-data');

const envCandidatePaths = Array.from(
  new Set([
    path.resolve(serverDir, '.env.local'),
    path.resolve(serverDir, '.env'),
    path.resolve(persistentSiblingDir, '.env'),
    path.resolve(process.cwd(), '.env.local'),
    path.resolve(process.cwd(), '.env'),
  ])
);
for (const envFilePath of envCandidatePaths) {
  if (fs.existsSync(envFilePath)) {
    dotenv.config({ path: envFilePath, override: false });
  }
}

function getServerGeminiApiKey(): string | null {
  const cleanKey = (raw?: string): string | null => {
    if (!raw) return null;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === 'MY_GEMINI_API_KEY') return null;
    return trimmed;
  };

  const fromEnv = cleanKey(process.env.GEMINI_API_KEY) || cleanKey(process.env.GOOGLE_API_KEY);
  if (fromEnv) return fromEnv;

  // On VPS/PM2, re-read server-side .env files on demand in case .env was updated after boot
  for (const envFilePath of envCandidatePaths) {
    try {
      if (!fs.existsSync(envFilePath)) continue;
      const parsed = dotenv.parse(fs.readFileSync(envFilePath, 'utf8'));
      const fromFile = cleanKey(parsed.GEMINI_API_KEY) || cleanKey(parsed.GOOGLE_API_KEY);
      if (fromFile) return fromFile;
    } catch {
      // Ignore unreadable env file
    }
  }
  return null;
}

function resolvePersistentDbPath(): string {
  const localDbPath = path.resolve(serverDir, 'cartorio_escala.db');
  let targetPath = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : localDbPath;

  // In production on VPS (compiled server.js), store SQLite outside the Git folder so git reset/deploy never wipes data
  if (!process.env.DB_PATH && isProdRuntime) {
    try {
      const parentDir = path.resolve(serverDir, '..');
      fs.accessSync(parentDir, fs.constants.W_OK);
      targetPath = path.join(persistentSiblingDir, 'cartorio_escala.db');
    } catch {
      targetPath = localDbPath;
    }
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });

  // Migrate legacy DB from project folder into persistent sibling folder once if needed
  if (targetPath !== localDbPath && !fs.existsSync(targetPath) && fs.existsSync(localDbPath)) {
    try {
      fs.copyFileSync(localDbPath, targetPath);
      for (const suffix of ['-wal', '-shm']) {
        if (fs.existsSync(localDbPath + suffix)) {
          fs.copyFileSync(localDbPath + suffix, targetPath + suffix);
        }
      }
      console.log(`Banco SQLite migrado com segurança para: ${targetPath}`);
    } catch (err) {
      console.warn('Aviso ao migrar banco SQLite existente:', err);
    }
  }

  return targetPath;
}

const app = express();
app.use(express.json({ limit: '5mb' }));

const dbPath = resolvePersistentDbPath();
console.log(`EscalaTabelionato SQLite DB: ${dbPath}`);
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Initialize SQLite Schema
function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sectors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      color_hex TEXT NOT NULL,
      color_bg TEXT NOT NULL,
      color_text TEXT NOT NULL,
      color_border TEXT NOT NULL,
      min_daily_staff INTEGER NOT NULL DEFAULT 2,
      ideal_daily_staff INTEGER NOT NULL DEFAULT 3,
      description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'Escrevente Autorizado',
      primary_sector_id INTEGER NOT NULL,
      secondary_sector_ids TEXT NOT NULL DEFAULT '[]',
      base_day_off_index INTEGER NOT NULL DEFAULT 0,
      paired_employee_id INTEGER NULL,
      pair_reason TEXT NOT NULL DEFAULT '',
      pair_mode TEXT NOT NULL DEFAULT 'PREFERENCIAL',
      shift_type TEXT NOT NULL DEFAULT '08:30 às 17:30',
      active INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (primary_sector_id) REFERENCES sectors(id)
    );

    CREATE TABLE IF NOT EXISTS vacations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'FERIAS_REGULAMENTARES',
      status TEXT NOT NULL DEFAULT 'APROVADA',
      substitute_employee_id INTEGER NULL,
      notes TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS schedule_overrides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      week_start TEXT NOT NULL,
      day_index INTEGER NOT NULL,
      employee_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      assigned_sector_id INTEGER NOT NULL,
      is_assistance INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      UNIQUE(week_start, day_index, employee_id),
      FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS swap_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      week_start TEXT NOT NULL,
      requester_id INTEGER NOT NULL,
      target_id INTEGER NOT NULL,
      requester_old_day INTEGER NOT NULL,
      target_old_day INTEGER NOT NULL,
      reason TEXT NOT NULL,
      impact_analysis TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS holidays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date_str TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'FERIADO_NACIONAL',
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS scheduled_days (
      date_str TEXT PRIMARY KEY,
      source TEXT NOT NULL DEFAULT 'MANUAL',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );
  `);

  // Seed default settings
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  insertSetting.run('admin_password', '1234');
  insertSetting.run('cartorio_name', 'Tabelionato e Registro Civil');
  insertSetting.run('anchor_monday', '2026-11-23');
  insertSetting.run('cycle_offset_adjust', '0');

  // Migrate/Initialize with the exact 6 sectors requested by the user and empty employees list
  const presetVersionRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('db_preset_version') as { value: string } | undefined;
  if (!presetVersionRow || presetVersionRow.value !== 'v2_user_requested_sectors') {
    const migrateTx = db.transaction(() => {
      db.prepare('DELETE FROM schedule_overrides').run();
      db.prepare('DELETE FROM swap_logs').run();
      db.prepare('DELETE FROM vacations').run();
      db.prepare('DELETE FROM employees').run();
      db.prepare('DELETE FROM sectors').run();
      try {
        db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('sectors', 'employees', 'vacations', 'schedule_overrides', 'swap_logs')").run();
      } catch (_e) {
        // Ignore if sqlite_sequence doesn't exist yet
      }

      const insertSector = db.prepare(`
        INSERT INTO sectors (name, code, color_hex, color_bg, color_text, color_border, min_daily_staff, ideal_daily_staff, description)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      insertSector.run(
        'Procuração',
        'PRO',
        '#D97706',
        'bg-amber-50',
        'text-amber-800',
        'border-amber-300',
        1,
        2,
        'Lavratura de procurações públicas, substabelecimentos, revogações e atendimento e-Notariado.'
      );
      insertSector.run(
        'Escrituras',
        'ESC',
        '#7C3AED',
        'bg-violet-50',
        'text-violet-800',
        'border-violet-300',
        1,
        2,
        'Lavratura de escrituras públicas, compra e venda, doações, inventários e atas notariais.'
      );
      insertSector.run(
        'Balcão',
        'BAL',
        '#2563EB',
        'bg-blue-50',
        'text-blue-800',
        'border-blue-300',
        2,
        3,
        'Atendimento de balcão, abertura e reconhecimento de firmas, autenticações e entrega de atos.'
      );
      insertSector.run(
        'Caixa',
        'CAX',
        '#0D9488',
        'bg-teal-50',
        'text-teal-800',
        'border-teal-300',
        1,
        2,
        'Recebimento de emolumentos, conferência de selos digitais e fechamento diário de caixa.'
      );
      insertSector.run(
        'Registro Civil',
        'RCV',
        '#E11D48',
        'bg-rose-50',
        'text-rose-800',
        'border-rose-300',
        1,
        2,
        'Registros de nascimento, casamento, óbito, averbações e emissão de certidões.'
      );
      insertSector.run(
        'Recepção',
        'REC',
        '#059669',
        'bg-emerald-50',
        'text-emerald-800',
        'border-emerald-300',
        1,
        2,
        'Recepção inicial, triagem de atendimento, distribuição de senhas e informações.'
      );

      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run('db_preset_version', 'v2_user_requested_sectors');
    });

    migrateTx();
  }

  // Non-destructive column migrations for signing clerks & AI-defined day off
  const sectorCols = (db.prepare('PRAGMA table_info(sectors)').all() as { name: string }[]).map((c) => c.name);
  if (!sectorCols.includes('requires_signer')) {
    db.exec('ALTER TABLE sectors ADD COLUMN requires_signer INTEGER NOT NULL DEFAULT 1');
    // Default Caixa & Recepção to not strictly requiring a signing clerk unless edited by admin
    db.prepare("UPDATE sectors SET requires_signer = 0 WHERE code IN ('CAX', 'REC')").run();
  }

  const empCols = (db.prepare('PRAGMA table_info(employees)').all() as { name: string }[]).map((c) => c.name);
  if (!empCols.includes('can_sign')) {
    db.exec('ALTER TABLE employees ADD COLUMN can_sign INTEGER NOT NULL DEFAULT 0');
  }
  if (!empCols.includes('day_off_auto')) {
    db.exec('ALTER TABLE employees ADD COLUMN day_off_auto INTEGER NOT NULL DEFAULT 1');
  }

  // Seed Brazilian National Holidays (2026-2027) once so admin can customize/add municipal closures
  const holidaysSeededRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('holidays_seeded_v1') as { value: string } | undefined;
  if (!holidaysSeededRow) {
    const defaultHolidays: [string, string, string, string][] = [
      ['2026-01-01', 'Confraternização Universal', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2026-02-17', 'Carnaval', 'PONTO_FACULTATIVO', 'Serventia fechada'],
      ['2026-04-03', 'Sexta-Feira Santa', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2026-04-21', 'Tiradentes', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2026-05-01', 'Dia do Trabalho', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2026-06-04', 'Corpus Christi', 'PONTO_FACULTATIVO', 'Serventia fechada'],
      ['2026-09-07', 'Independência do Brasil', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2026-10-12', 'Nossa Senhora Aparecida', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2026-11-02', 'Finados', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2026-11-15', 'Proclamação da República', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2026-11-20', 'Dia da Consciência Negra', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2026-12-25', 'Natal', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2027-01-01', 'Confraternização Universal', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2027-02-09', 'Carnaval', 'PONTO_FACULTATIVO', 'Serventia fechada'],
      ['2027-03-26', 'Sexta-Feira Santa', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2027-04-21', 'Tiradentes', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2027-05-01', 'Dia do Trabalho', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2027-05-27', 'Corpus Christi', 'PONTO_FACULTATIVO', 'Serventia fechada'],
      ['2027-09-07', 'Independência do Brasil', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2027-10-12', 'Nossa Senhora Aparecida', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2027-11-02', 'Finados', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2027-11-15', 'Proclamação da República', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2027-11-20', 'Dia da Consciência Negra', 'FERIADO_NACIONAL', 'Serventia fechada'],
      ['2027-12-25', 'Natal', 'FERIADO_NACIONAL', 'Serventia fechada'],
    ];
    const seedHolidaysTx = db.transaction(() => {
      const insHoliday = db.prepare('INSERT OR IGNORE INTO holidays (date_str, name, type, notes) VALUES (?, ?, ?, ?)');
      for (const h of defaultHolidays) {
        insHoliday.run(h[0], h[1], h[2], h[3]);
      }
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run('holidays_seeded_v1', '1');
    });
    seedHolidaysTx();
  }
}

initDatabase();

// Helper functions for dates and cycle arithmetic
function parseISODate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
}

function formatISODate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMondayOfDate(dateStr?: string): string {
  const d = dateStr ? parseISODate(dateStr) : new Date(Date.UTC(2026, 10, 23, 12, 0, 0));
  const day = d.getUTCDay(); // 0=Sun, 1=Mon...
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return formatISODate(d);
}

function addDays(dateStr: string, days: number): string {
  const d = parseISODate(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return formatISODate(d);
}

function getSetting(key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

function setSetting(key: string, value: string): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

function verifyAdminPassword(req: Request, res: Response, next: NextFunction) {
  const provided = req.headers['x-admin-password'] as string | undefined;
  const expected = getSetting('admin_password', '1234');
  if (!provided || provided !== expected) {
    res.status(401).json({
      error: 'Acesso restrito. Informe a senha de organização do cartório para realizar alterações.',
    });
    return;
  }
  next();
}

const DAY_LABELS = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const DAY_SHORT = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

interface RawEmployee {
  id: number;
  name: string;
  role: string;
  primary_sector_id: number;
  secondary_sector_ids: string;
  base_day_off_index: number;
  day_off_auto: number;
  can_sign: number;
  paired_employee_id: number | null;
  pair_reason: string;
  pair_mode: string;
  shift_type: string;
  active: number;
  notes: string;
}

interface ParsedEmployee {
  id: number;
  name: string;
  role: string;
  primary_sector_id: number;
  secondary_sector_ids: number[];
  base_day_off_index: number;
  day_off_auto: boolean;
  can_sign: boolean;
  paired_employee_id: number | null;
  pair_reason: string;
  pair_mode: 'PREFERENCIAL' | 'ESTRITO';
  active: boolean;
  notes: string;
}

function getAllEmployees(): ParsedEmployee[] {
  const rows = db.prepare('SELECT * FROM employees ORDER BY name COLLATE NOCASE ASC').all() as RawEmployee[];
  return rows
    .map((r) => ({
      id: r.id,
      name: r.name,
      role: r.role,
      primary_sector_id: r.primary_sector_id,
      secondary_sector_ids: JSON.parse(r.secondary_sector_ids || '[]'),
      base_day_off_index: r.base_day_off_index,
      day_off_auto: r.day_off_auto !== 0,
      can_sign: r.can_sign === 1,
      paired_employee_id: r.paired_employee_id,
      pair_reason: r.pair_reason,
      pair_mode: (r.pair_mode === 'ESTRITO' ? 'ESTRITO' : 'PREFERENCIAL') as 'PREFERENCIAL' | 'ESTRITO',
      active: r.active === 1,
      notes: r.notes,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
}

function getAllSectors() {
  const rows = db.prepare('SELECT * FROM sectors ORDER BY id ASC').all() as {
    id: number;
    name: string;
    code: string;
    color_hex: string;
    color_bg: string;
    color_text: string;
    color_border: string;
    min_daily_staff: number;
    ideal_daily_staff: number;
    requires_signer: number;
    description: string;
  }[];
  return rows.map((s) => ({
    ...s,
    requires_signer: s.requires_signer !== 0,
  }));
}

function getWeekOffset(weekStart: string): number {
  const anchorMonday = getSetting('anchor_monday', '2026-11-23');
  const manualAdjust = parseInt(getSetting('cycle_offset_adjust', '0'), 10) || 0;
  const d1 = parseISODate(anchorMonday);
  const d2 = parseISODate(weekStart);
  const diffMs = d2.getTime() - d1.getTime();
  const diffWeeks = Math.round(diffMs / (7 * 24 * 60 * 60 * 1000));
  return diffWeeks + manualAdjust;
}

function getCyclicDayOff(baseDayOffIndex: number, weekOffset: number): number {
  return ((baseDayOffIndex + weekOffset) % 6 + 6) % 6;
}

function markDateAsScheduled(dateStr: string, source = 'MANUAL') {
  db.prepare(`
    INSERT INTO scheduled_days (date_str, source)
    VALUES (?, ?)
    ON CONFLICT(date_str) DO UPDATE SET source = excluded.source
  `).run(dateStr, source);
}

function markWeekAsScheduled(weekStart: string, source = 'SEMANAL') {
  const stmt = db.prepare(`
    INSERT INTO scheduled_days (date_str, source)
    VALUES (?, ?)
    ON CONFLICT(date_str) DO UPDATE SET source = excluded.source
  `);
  for (let d = 0; d < 6; d++) {
    stmt.run(addDays(weekStart, d), source);
  }
}

function markMonthAsScheduled(year: number, month: number, source = 'MENSAL'): number {
  const lastDay = new Date(Date.UTC(year, month, 0, 12, 0, 0)).getUTCDate();
  const stmt = db.prepare(`
    INSERT INTO scheduled_days (date_str, source)
    VALUES (?, ?)
    ON CONFLICT(date_str) DO UPDATE SET source = excluded.source
  `);
  let count = 0;
  for (let d = 1; d <= lastDay; d++) {
    const dt = new Date(Date.UTC(year, month - 1, d, 12, 0, 0));
    if (dt.getUTCDay() === 0) continue; // Sunday
    stmt.run(formatISODate(dt), source);
    count++;
  }
  return count;
}

// Compute complete weekly schedule + auto cross-sector assistance suggestions & metrics
function computeWeekSchedule(rawWeekStart?: string, autoAssignAssistance = true, ignoreScheduledGate = false) {
  const weekStart = getMondayOfDate(rawWeekStart);
  const weekEnd = addDays(weekStart, 5);
  const weekOffset = getWeekOffset(weekStart);
  const sectors = getAllSectors();
  const employees = getAllEmployees().filter((e) => e.active);
  const vacations = db.prepare(`
    SELECT * FROM vacations
    WHERE status != 'CANCELADA'
      AND end_date >= ? AND start_date <= ?
  `).all(weekStart, weekEnd) as {
    id: number;
    employee_id: number;
    start_date: string;
    end_date: string;
    type: string;
    status: string;
    substitute_employee_id: number | null;
    notes: string;
  }[];

  const overrides = db.prepare(`
    SELECT * FROM schedule_overrides WHERE week_start = ?
  `).all(weekStart) as {
    id: number;
    week_start: string;
    day_index: number;
    employee_id: number;
    status: string;
    assigned_sector_id: number;
    is_assistance: number;
    note: string;
  }[];

  const overrideMap = new Map<string, (typeof overrides)[0]>();
  for (const ov of overrides) {
    overrideMap.set(`${ov.day_index}_${ov.employee_id}`, ov);
  }

  const weekHolidays = db.prepare(`
    SELECT * FROM holidays
    WHERE date_str >= ? AND date_str <= ?
  `).all(weekStart, weekEnd) as {
    id: number;
    date_str: string;
    name: string;
    type: string;
    notes: string;
  }[];
  const holidayByDate = new Map(weekHolidays.map((h) => [h.date_str, h]));

  const scheduledRows = db.prepare(`
    SELECT date_str FROM scheduled_days
    WHERE date_str >= ? AND date_str <= ?
  `).all(weekStart, weekEnd) as { date_str: string }[];
  const scheduledDateSet = new Set(scheduledRows.map((r) => r.date_str));
  for (const ov of overrides) {
    scheduledDateSet.add(addDays(weekStart, ov.day_index));
  }

  const days = [0, 1, 2, 3, 4, 5].map((dayIdx) => {
    const dateStr = addDays(weekStart, dayIdx);
    const [, m, d] = dateStr.split('-');
    const holiday = holidayByDate.get(dateStr);
    return {
      day_index: dayIdx,
      date_str: dateStr,
      label: DAY_LABELS[dayIdx],
      short_date: `${d}/${m}`,
      is_holiday: Boolean(holiday),
      holiday_name: holiday ? holiday.name : null,
      holiday_type: holiday ? holiday.type : null,
      is_scheduled: ignoreScheduledGate ? true : scheduledDateSet.has(dateStr),
    };
  });

  // Precalculate each employee's cyclic day off for this week
  const empCyclicDayOff = new Map<number, number>();
  for (const emp of employees) {
    empCyclicDayOff.set(emp.id, getCyclicDayOff(emp.base_day_off_index, weekOffset));
  }

  // Build initial daily assignments
  const assignments: {
    day_index: number;
    date_str: string;
    employee_id: number;
    employee_name: string;
    employee_role: string;
    can_sign: boolean;
    primary_sector_id: number;
    assigned_sector_id: number;
    status: string;
    is_assistance: boolean;
    cyclic_day_off: number;
    paired_employee_id: number | null;
    paired_together_today: boolean;
    note: string;
    is_override: boolean;
  }[] = [];

  for (const day of days) {
    for (const emp of employees) {
      const key = `${day.day_index}_${emp.id}`;
      const ov = overrideMap.get(key);
      const cyclicOff = empCyclicDayOff.get(emp.id) ?? 0;

      // Check active vacation on this specific date
      const activeVac = vacations.find(
        (v) => v.employee_id === emp.id && day.date_str >= v.start_date && day.date_str <= v.end_date
      );

      if (day.is_holiday) {
        assignments.push({
          day_index: day.day_index,
          date_str: day.date_str,
          employee_id: emp.id,
          employee_name: emp.name,
          employee_role: emp.role,
          can_sign: emp.can_sign,
          primary_sector_id: emp.primary_sector_id,
          assigned_sector_id: emp.primary_sector_id,
          status: 'FERIADO',
          is_assistance: false,
          cyclic_day_off: cyclicOff,
          paired_employee_id: emp.paired_employee_id,
          paired_together_today: false,
          note: `Serventia Fechada — ${day.holiday_name || 'Feriado'}`,
          is_override: false,
        });
      } else if (activeVac) {
        assignments.push({
          day_index: day.day_index,
          date_str: day.date_str,
          employee_id: emp.id,
          employee_name: emp.name,
          employee_role: emp.role,
          can_sign: emp.can_sign,
          primary_sector_id: emp.primary_sector_id,
          assigned_sector_id: emp.primary_sector_id,
          status: 'FERIAS',
          is_assistance: false,
          cyclic_day_off: cyclicOff,
          paired_employee_id: emp.paired_employee_id,
          paired_together_today: false,
          note: `Em Férias (${activeVac.start_date.slice(8, 10)}/${activeVac.start_date.slice(5, 7)} a ${activeVac.end_date.slice(8, 10)}/${activeVac.end_date.slice(5, 7)})`,
          is_override: false,
        });
      } else if (!day.is_scheduled) {
        assignments.push({
          day_index: day.day_index,
          date_str: day.date_str,
          employee_id: emp.id,
          employee_name: emp.name,
          employee_role: emp.role,
          can_sign: emp.can_sign,
          primary_sector_id: emp.primary_sector_id,
          assigned_sector_id: emp.primary_sector_id,
          status: 'SEM_ESCALA',
          is_assistance: false,
          cyclic_day_off: cyclicOff,
          paired_employee_id: emp.paired_employee_id,
          paired_together_today: false,
          note: 'Escala ainda não gerada',
          is_override: false,
        });
      } else if (ov) {
        assignments.push({
          day_index: day.day_index,
          date_str: day.date_str,
          employee_id: emp.id,
          employee_name: emp.name,
          employee_role: emp.role,
          can_sign: emp.can_sign,
          primary_sector_id: emp.primary_sector_id,
          assigned_sector_id: ov.assigned_sector_id,
          status: ov.status,
          is_assistance: ov.is_assistance === 1,
          cyclic_day_off: cyclicOff,
          paired_employee_id: emp.paired_employee_id,
          paired_together_today: false,
          note: ov.note || '',
          is_override: true,
        });
      } else {
        const isDayOff = day.day_index === cyclicOff;
        assignments.push({
          day_index: day.day_index,
          date_str: day.date_str,
          employee_id: emp.id,
          employee_name: emp.name,
          employee_role: emp.role,
          can_sign: emp.can_sign,
          primary_sector_id: emp.primary_sector_id,
          assigned_sector_id: emp.primary_sector_id,
          status: isDayOff ? 'FOLGA_CICLO' : 'TRABALHANDO',
          is_assistance: false,
          cyclic_day_off: cyclicOff,
          paired_employee_id: emp.paired_employee_id,
          paired_together_today: false,
          note: isDayOff ? `Folga do Ciclo (${DAY_SHORT[cyclicOff]})` : '',
          is_override: false,
        });
      }
    }
  }

  // Dynamic Cross-Sector Assistance Auto-Balancing (Signer-First + Minimum Headcount)
  if (autoAssignAssistance) {
    const empById = new Map(employees.map((e) => [e.id, e]));
    const sectorById = new Map(sectors.map((s) => [s.id, s]));

    for (const day of days) {
      if (day.is_holiday || !day.is_scheduled) continue;
      const dayAssignments = assignments.filter((a) => a.day_index === day.day_index);

      const getSectorCount = (secId: number) =>
        dayAssignments.filter(
          (a) => (a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA') && a.assigned_sector_id === secId
        ).length;

      const getSectorSignerCount = (secId: number) =>
        dayAssignments.filter(
          (a) =>
            (a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA') &&
            a.assigned_sector_id === secId &&
            a.can_sign
        ).length;

      // Priority 1: Ensure every sector that requires a signer has at least 1 signing clerk present
      // Candidates are sorted by the employee's configured assistance priority order (1ª Ajuda -> 2ª Ajuda -> 3ª Ajuda)
      for (const sec of sectors) {
        if (!sec.requires_signer) continue;
        if (getSectorSignerCount(sec.id) > 0) continue;

        const signerCandidates = dayAssignments
          .filter((a) => {
            if (a.is_override || a.status !== 'TRABALHANDO' || a.is_assistance) return false;
            if (!a.can_sign || a.primary_sector_id === sec.id) return false;
            const emp = empById.get(a.employee_id);
            if (!emp || !emp.secondary_sector_ids.includes(sec.id)) return false;
            const originSector = sectorById.get(a.primary_sector_id);
            if (!originSector) return false;
            // Never leave origin sector without a signer if origin requires one
            if (originSector.requires_signer && getSectorSignerCount(originSector.id) <= 1) return false;
            return getSectorCount(originSector.id) > originSector.min_daily_staff;
          })
          .sort((a, b) => {
            const empA = empById.get(a.employee_id)!;
            const empB = empById.get(b.employee_id)!;
            const prioA = empA.secondary_sector_ids.indexOf(sec.id);
            const prioB = empB.secondary_sector_ids.indexOf(sec.id);
            if (prioA !== prioB) return prioA - prioB; // 0 (1ª Ajuda) before 1 (2ª Ajuda) before 2 (3ª Ajuda)
            const origA = sectorById.get(a.primary_sector_id)!;
            const origB = sectorById.get(b.primary_sector_id)!;
            const surplusA = getSectorCount(origA.id) - origA.min_daily_staff;
            const surplusB = getSectorCount(origB.id) - origB.min_daily_staff;
            return surplusB - surplusA;
          });

        const signerCandidate = signerCandidates[0];
        if (signerCandidate) {
          const emp = empById.get(signerCandidate.employee_id);
          const prioRank = emp ? emp.secondary_sector_ids.indexOf(sec.id) + 1 : 1;
          const originSector = sectorById.get(signerCandidate.primary_sector_id);
          signerCandidate.assigned_sector_id = sec.id;
          signerCandidate.status = 'ASSISTENCIA';
          signerCandidate.is_assistance = true;
          signerCandidate.note = `Assistência de assinatura (${prioRank}ª ajuda): cobrindo escrevente em ${sec.name} (origem: ${originSector?.code || ''})`;
        }
      }

      // Priority 2: Fill headcount deficits following the employee's assistance priority order (1ª Ajuda -> 2ª Ajuda -> 3ª Ajuda)
      for (const sec of sectors) {
        let currentCount = getSectorCount(sec.id);
        while (currentCount < sec.min_daily_staff) {
          const eligibleCandidates = dayAssignments
            .filter((a) => {
              if (a.is_override || a.status !== 'TRABALHANDO' || a.is_assistance) return false;
              if (a.primary_sector_id === sec.id) return false;
              const emp = empById.get(a.employee_id);
              if (!emp || !emp.secondary_sector_ids.includes(sec.id)) return false;
              const originSector = sectorById.get(a.primary_sector_id);
              if (!originSector) return false;
              if (a.can_sign && originSector.requires_signer && getSectorSignerCount(originSector.id) <= 1) {
                return false;
              }
              const originCount = getSectorCount(originSector.id);
              return originCount > originSector.min_daily_staff;
            })
            .sort((a, b) => {
              const empA = empById.get(a.employee_id)!;
              const empB = empById.get(b.employee_id)!;
              const prioA = empA.secondary_sector_ids.indexOf(sec.id);
              const prioB = empB.secondary_sector_ids.indexOf(sec.id);
              if (prioA !== prioB) return prioA - prioB; // 0 (1ª Ajuda) before 1 (2ª Ajuda) before 2 (3ª Ajuda)
              const origA = sectorById.get(a.primary_sector_id)!;
              const origB = sectorById.get(b.primary_sector_id)!;
              const surplusA = getSectorCount(origA.id) - origA.min_daily_staff;
              const surplusB = getSectorCount(origB.id) - origB.min_daily_staff;
              return surplusB - surplusA;
            });

          const candidateAssignment = eligibleCandidates[0];
          if (!candidateAssignment) break;

          const emp = empById.get(candidateAssignment.employee_id);
          const prioRank = emp ? emp.secondary_sector_ids.indexOf(sec.id) + 1 : 1;
          const originSector = sectorById.get(candidateAssignment.primary_sector_id);
          candidateAssignment.assigned_sector_id = sec.id;
          candidateAssignment.status = 'ASSISTENCIA';
          candidateAssignment.is_assistance = true;
          candidateAssignment.note = `Assistência automática (${prioRank}ª ajuda): cedido de ${originSector?.code || 'Origem'} para cobrir ${sec.name}`;
          currentCount = getSectorCount(sec.id);
        }
      }
    }
  }

  // Mark paired_together_today
  for (const day of days) {
    const dayAssignments = assignments.filter((a) => a.day_index === day.day_index);
    for (const a of dayAssignments) {
      if (a.paired_employee_id) {
        const partner = dayAssignments.find((p) => p.employee_id === a.paired_employee_id);
        const bothOff =
          (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA') &&
          partner &&
          (partner.status === 'FOLGA_CICLO' || partner.status === 'FOLGA_TROCADA');
        a.paired_together_today = Boolean(bothOff);
      }
    }
  }

  // Compute Sector Daily Metrics (including signer coverage & closed holidays)
  const sector_metrics: {
    sector_id: number;
    sector_name: string;
    day_index: number;
    date_str: string;
    min_required: number;
    ideal_required: number;
    requires_signer: boolean;
    signers_present: number;
    missing_signer: boolean;
    primary_present: number;
    assistants_in: number;
    assistants_out: number;
    effective_present: number;
    on_day_off: number;
    on_vacation: number;
    is_holiday: boolean;
    holiday_name: string | null;
    status: 'ESTAVEL' | 'ATENCAO' | 'CRITICO' | 'FERIADO' | 'SEM_ESCALA';
    deficit: number;
  }[] = [];

  let totalCritical = 0;
  let totalMissingSignerSlots = 0;
  let totalWarning = 0;

  for (const sec of sectors) {
    for (const day of days) {
      if (day.is_holiday) {
        sector_metrics.push({
          sector_id: sec.id,
          sector_name: sec.name,
          day_index: day.day_index,
          date_str: day.date_str,
          min_required: sec.min_daily_staff,
          ideal_required: sec.ideal_daily_staff,
          requires_signer: sec.requires_signer,
          signers_present: 0,
          missing_signer: false,
          primary_present: 0,
          assistants_in: 0,
          assistants_out: 0,
          effective_present: 0,
          on_day_off: 0,
          on_vacation: 0,
          is_holiday: true,
          holiday_name: day.holiday_name,
          status: 'FERIADO',
          deficit: 0,
        });
        continue;
      }

      if (!day.is_scheduled) {
        const dayAssignmentsUnsched = assignments.filter((a) => a.day_index === day.day_index);
        const onVacUnsched = dayAssignmentsUnsched.filter(
          (a) => a.primary_sector_id === sec.id && a.status === 'FERIAS'
        ).length;
        sector_metrics.push({
          sector_id: sec.id,
          sector_name: sec.name,
          day_index: day.day_index,
          date_str: day.date_str,
          min_required: sec.min_daily_staff,
          ideal_required: sec.ideal_daily_staff,
          requires_signer: sec.requires_signer,
          signers_present: 0,
          missing_signer: false,
          primary_present: 0,
          assistants_in: 0,
          assistants_out: 0,
          effective_present: 0,
          on_day_off: 0,
          on_vacation: onVacUnsched,
          is_holiday: false,
          holiday_name: null,
          status: 'SEM_ESCALA',
          deficit: 0,
        });
        continue;
      }

      const dayAssignments = assignments.filter((a) => a.day_index === day.day_index);
      const primaryPresent = dayAssignments.filter(
        (a) => a.primary_sector_id === sec.id && a.assigned_sector_id === sec.id && a.status === 'TRABALHANDO'
      ).length;
      const assistantsIn = dayAssignments.filter(
        (a) => a.assigned_sector_id === sec.id && a.primary_sector_id !== sec.id && (a.status === 'ASSISTENCIA' || a.status === 'TRABALHANDO')
      ).length;
      const assistantsOut = dayAssignments.filter(
        (a) => a.primary_sector_id === sec.id && a.assigned_sector_id !== sec.id && (a.status === 'ASSISTENCIA' || a.status === 'TRABALHANDO')
      ).length;
      const effectivePresent = primaryPresent + assistantsIn;
      const signersPresent = dayAssignments.filter(
        (a) =>
          a.assigned_sector_id === sec.id &&
          (a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA') &&
          a.can_sign
      ).length;
      const missingSigner = Boolean(sec.requires_signer && signersPresent === 0);

      const onDayOff = dayAssignments.filter(
        (a) => a.primary_sector_id === sec.id && (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA')
      ).length;
      const onVacation = dayAssignments.filter(
        (a) => a.primary_sector_id === sec.id && a.status === 'FERIAS'
      ).length;

      let status: 'ESTAVEL' | 'ATENCAO' | 'CRITICO' | 'FERIADO' = 'ESTAVEL';
      if (missingSigner) {
        totalMissingSignerSlots++;
      }
      if (effectivePresent < sec.min_daily_staff || missingSigner) {
        status = 'CRITICO';
        totalCritical++;
      } else if (effectivePresent < sec.ideal_daily_staff) {
        status = 'ATENCAO';
        totalWarning++;
      }

      sector_metrics.push({
        sector_id: sec.id,
        sector_name: sec.name,
        day_index: day.day_index,
        date_str: day.date_str,
        min_required: sec.min_daily_staff,
        ideal_required: sec.ideal_daily_staff,
        requires_signer: sec.requires_signer,
        signers_present: signersPresent,
        missing_signer: missingSigner,
        primary_present: primaryPresent,
        assistants_in: assistantsIn,
        assistants_out: assistantsOut,
        effective_present: effectivePresent,
        on_day_off: onDayOff,
        on_vacation: onVacation,
        is_holiday: false,
        holiday_name: null,
        status,
        deficit: Math.max(0, sec.min_daily_staff - effectivePresent),
      });
    }
  }

  // Paired couples statistics
  const seenPairs = new Set<string>();
  let pairedCouplesTotal = 0;
  let pairedCouplesMatched = 0;

  for (const emp of employees) {
    if (emp.paired_employee_id) {
      const pairKey = [emp.id, emp.paired_employee_id].sort((a, b) => a - b).join('_');
      if (!seenPairs.has(pairKey)) {
        seenPairs.add(pairKey);
        pairedCouplesTotal++;
        const empOffDays = assignments
          .filter((a) => a.employee_id === emp.id && (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA'))
          .map((a) => a.day_index);
        const partnerOffDays = assignments
          .filter((a) => a.employee_id === emp.paired_employee_id && (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA'))
          .map((a) => a.day_index);
        if (empOffDays.some((d) => partnerOffDays.includes(d))) {
          pairedCouplesMatched++;
        }
      }
    }
  }

  // Next 6 weeks cycle preview (Seg -> Ter -> Qua -> Qui -> Sex -> Sab -> Reinicia)
  const next_6_weeks_cycle = [0, 1, 2, 3, 4, 5].map((delta) => {
    const wStart = addDays(weekStart, delta * 7);
    const wEnd = addDays(wStart, 5);
    const wOffset = weekOffset + delta;
    const empDays: Record<number, number> = {};
    for (const emp of employees) {
      empDays[emp.id] = getCyclicDayOff(emp.base_day_off_index, wOffset);
    }
    return {
      week_offset: wOffset,
      week_start: wStart,
      week_label: `${wStart.slice(8, 10)}/${wStart.slice(5, 7)} a ${wEnd.slice(8, 10)}/${wEnd.slice(5, 7)}`,
      employee_days_off: empDays,
    };
  });

  const openDaysCount = days.filter((d) => !d.is_holiday).length;
  const scheduledDaysCount = days.filter((d) => !d.is_holiday && d.is_scheduled).length;
  const totalSlots = Math.max(1, sectors.length * scheduledDaysCount);
  const healthySlots = totalSlots - totalCritical - totalWarning * 0.35;
  const overallHealthPct =
    scheduledDaysCount === 0 ? 100 : Math.max(0, Math.min(100, Math.round((healthySlots / totalSlots) * 100)));

  const cycleNumber = ((weekOffset % 6) + 6) % 6 + 1;

  return {
    week_start: weekStart,
    week_end: weekEnd,
    week_offset: weekOffset,
    cycle_step_label: `Etapa ${cycleNumber}/6 do Ciclo Rotativo (Seg → Sáb)`,
    is_scheduled: scheduledDaysCount > 0,
    scheduled_days_count: scheduledDaysCount,
    open_days_count: openDaysCount,
    days,
    assignments,
    sector_metrics,
    summary: {
      total_active_employees: employees.length,
      total_assistances_allocated: assignments.filter((a) => a.is_assistance).length,
      total_critical_slots: totalCritical,
      total_missing_signer_slots: totalMissingSignerSlots,
      total_warning_slots: totalWarning,
      total_holidays_in_week: days.filter((d) => d.is_holiday).length,
      paired_couples_total: pairedCouplesTotal,
      paired_couples_matched: pairedCouplesMatched,
      employees_on_vacation: new Set(assignments.filter((a) => a.status === 'FERIAS').map((a) => a.employee_id)).size,
      overall_health_pct: overallHealthPct,
    },
    next_6_weeks_cycle,
  };
}

// ==================== API ROUTES ====================

// 1. Public Bootstrap & Schedule Read Route (used by both Employee View and Admin View)
app.get('/api/bootstrap', (req: Request, res: Response) => {
  try {
    const weekStart = getMondayOfDate(req.query.week_start as string | undefined);
    const sectors = getAllSectors();
    const employees = getAllEmployees();
    const vacations = db.prepare(`
      SELECT v.*, e.name as employee_name, s.name as sector_name, sub.name as substitute_name
      FROM vacations v
      JOIN employees e ON e.id = v.employee_id
      JOIN sectors s ON s.id = e.primary_sector_id
      LEFT JOIN employees sub ON sub.id = v.substitute_employee_id
      ORDER BY v.start_date ASC
    `).all();
    const swapLogs = db.prepare(`
      SELECT l.*, req.name as requester_name, tgt.name as target_name
      FROM swap_logs l
      JOIN employees req ON req.id = l.requester_id
      JOIN employees tgt ON tgt.id = l.target_id
      ORDER BY l.id DESC LIMIT 25
    `).all();
    const holidays = db.prepare('SELECT * FROM holidays ORDER BY date_str ASC').all();

    const schedule = computeWeekSchedule(weekStart, true);

    res.json({
      cartorio_name: getSetting('cartorio_name', '1º Tabelionato de Notas e Registro Civil'),
      anchor_monday: getSetting('anchor_monday', '2026-11-23'),
      sectors,
      employees,
      vacations,
      holidays,
      swap_logs: swapLogs,
      schedule,
    });
  } catch (error: any) {
    console.error('Error in /api/bootstrap:', error);
    res.status(500).json({ error: error.message || 'Erro ao carregar dados do cartório.' });
  }
});

// 2. Verify Admin Password
app.post('/api/auth/verify', (req: Request, res: Response) => {
  const { password } = req.body;
  const expected = getSetting('admin_password', '1234');
  if (password && String(password) === expected) {
    res.json({ authenticated: true });
  } else {
    res.status(401).json({ authenticated: false, error: 'Senha incorreta. Tente novamente.' });
  }
});

// 3. Update Cartório Settings / Admin Password
app.post('/api/settings', verifyAdminPassword, (req: Request, res: Response) => {
  const { cartorio_name, new_password } = req.body;
  if (cartorio_name && String(cartorio_name).trim()) {
    setSetting('cartorio_name', String(cartorio_name).trim());
  }
  if (new_password && String(new_password).trim().length >= 4) {
    setSetting('admin_password', String(new_password).trim());
  }
  res.json({
    success: true,
    cartorio_name: getSetting('cartorio_name'),
  });
});

// 4. Advance or Shift Entire Team's Rotating Cycle (+1 or -1 Step, or Reset to Monday)
app.post('/api/cycle/shift', verifyAdminPassword, (req: Request, res: Response) => {
  const { delta, week_start } = req.body;
  const currentAdjust = parseInt(getSetting('cycle_offset_adjust', '0'), 10) || 0;
  const newAdjust = delta === 0 ? 0 : currentAdjust + (Number(delta) || 1);
  setSetting('cycle_offset_adjust', String(newAdjust));

  if (week_start) {
    // Clear non-manual overrides for this week so new cycle shines through cleanly
    db.prepare('DELETE FROM schedule_overrides WHERE week_start = ?').run(getMondayOfDate(week_start));
  }

  res.json({
    success: true,
    cycle_offset_adjust: newAdjust,
  });
});

// 5. CRUD Sectors
app.post('/api/sectors', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const {
      name,
      code,
      color_hex,
      color_bg,
      color_text,
      color_border,
      min_daily_staff,
      ideal_daily_staff,
      requires_signer,
      description,
    } = req.body;
    if (!name || !code) {
      res.status(400).json({ error: 'Nome e sigla do setor são obrigatórios.' });
      return;
    }
    const reqSignerVal = requires_signer === false || requires_signer === 0 ? 0 : 1;
    const result = db.prepare(`
      INSERT INTO sectors (name, code, color_hex, color_bg, color_text, color_border, min_daily_staff, ideal_daily_staff, requires_signer, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      String(name).trim(),
      String(code).trim().toUpperCase().slice(0, 4),
      color_hex || '#2563EB',
      color_bg || 'bg-blue-50',
      color_text || 'text-blue-800',
      color_border || 'border-blue-300',
      Math.max(1, Number(min_daily_staff) || 1),
      Math.max(1, Number(ideal_daily_staff) || 2),
      reqSignerVal,
      description || ''
    );
    res.json({ id: result.lastInsertRowid, success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Erro ao criar setor.' });
  }
});

app.put('/api/sectors/:id', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM sectors WHERE id = ?').get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Setor não encontrado.' });
      return;
    }
    const {
      name,
      code,
      color_hex,
      color_bg,
      color_text,
      color_border,
      min_daily_staff,
      ideal_daily_staff,
      requires_signer,
      description,
    } = req.body;
    const reqSignerVal =
      requires_signer !== undefined
        ? requires_signer === false || requires_signer === 0
          ? 0
          : 1
        : existing.requires_signer ?? 1;
    db.prepare(`
      UPDATE sectors
      SET name = ?, code = ?, color_hex = ?, color_bg = ?, color_text = ?, color_border = ?,
          min_daily_staff = ?, ideal_daily_staff = ?, requires_signer = ?, description = ?
      WHERE id = ?
    `).run(
      name !== undefined ? String(name).trim() : existing.name,
      code !== undefined ? String(code).trim().toUpperCase().slice(0, 4) : existing.code,
      color_hex || existing.color_hex,
      color_bg || existing.color_bg,
      color_text || existing.color_text,
      color_border || existing.color_border,
      min_daily_staff !== undefined ? Math.max(1, Number(min_daily_staff)) : existing.min_daily_staff,
      ideal_daily_staff !== undefined ? Math.max(1, Number(ideal_daily_staff)) : existing.ideal_daily_staff,
      reqSignerVal,
      description !== undefined ? description : existing.description,
      id
    );
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Erro ao atualizar setor.' });
  }
});

app.delete('/api/sectors/:id', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    const totalSectors = (db.prepare('SELECT COUNT(*) as count FROM sectors').get() as { count: number }).count;
    if (totalSectors <= 1) {
      res.status(400).json({ error: 'O cartório precisa manter pelo menos 1 setor ativo.' });
      return;
    }
    const fallbackSector = db.prepare('SELECT id FROM sectors WHERE id != ? ORDER BY id ASC LIMIT 1').get(id) as { id: number } | undefined;
    if (fallbackSector) {
      db.prepare('UPDATE employees SET primary_sector_id = ? WHERE primary_sector_id = ?').run(fallbackSector.id, id);
      db.prepare('UPDATE schedule_overrides SET assigned_sector_id = ? WHERE assigned_sector_id = ?').run(fallbackSector.id, id);
    }
    db.prepare('DELETE FROM sectors WHERE id = ?').run(id);
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Erro ao excluir setor.' });
  }
});

// 6. CRUD Employees + Paired Day-Off Synchronization
app.post('/api/employees', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const {
      name,
      role,
      primary_sector_id,
      secondary_sector_ids,
      base_day_off_index,
      day_off_auto,
      can_sign,
      paired_employee_id,
      pair_reason,
      pair_mode,
      notes,
    } = req.body;

    if (!name || !primary_sector_id) {
      res.status(400).json({ error: 'Nome e setor principal do colaborador são obrigatórios.' });
      return;
    }

    const isAutoDayOff = day_off_auto !== false && day_off_auto !== 0;
    const isSigner = Boolean(can_sign);
    const priSectorId = Number(primary_sector_id);
    const partnerId = paired_employee_id ? Number(paired_employee_id) : null;

    let effectiveBaseDayOff = Number(base_day_off_index) || 0;

    if (partnerId) {
      const partner = db.prepare('SELECT base_day_off_index FROM employees WHERE id = ?').get(partnerId) as { base_day_off_index: number } | undefined;
      if (partner) {
        effectiveBaseDayOff = partner.base_day_off_index;
      }
    } else if (isAutoDayOff) {
      // Pick the weekday (0..5) with fewest colleagues (and fewest signing clerks if this employee signs) in the same sector
      const existingPeers = getAllEmployees().filter((e) => e.active && e.primary_sector_id === priSectorId);
      let bestDay = 0;
      let bestScore = Infinity;
      for (let d = 0; d < 6; d++) {
        const peerCountOnDay = existingPeers.filter((p) => p.base_day_off_index === d).length;
        const signerCountOnDay = existingPeers.filter((p) => p.can_sign && p.base_day_off_index === d).length;
        const score = peerCountOnDay * 10 + (isSigner ? signerCountOnDay * 50 : 0);
        if (score < bestScore) {
          bestScore = score;
          bestDay = d;
        }
      }
      effectiveBaseDayOff = bestDay;
    }

    const orderedSecondaryIds = Array.isArray(secondary_sector_ids)
      ? Array.from(
          new Set(
            secondary_sector_ids
              .map(Number)
              .filter((sid) => Number.isInteger(sid) && sid > 0 && sid !== priSectorId)
          )
        )
      : [];

    const result = db.prepare(`
      INSERT INTO employees (
        name, role, primary_sector_id, secondary_sector_ids, base_day_off_index,
        day_off_auto, can_sign, paired_employee_id, pair_reason, pair_mode, shift_type, active, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Turno Único', 1, ?)
    `).run(
      String(name).trim(),
      role || (isSigner ? 'Escrevente que Assina' : 'Escrevente'),
      priSectorId,
      JSON.stringify(orderedSecondaryIds),
      effectiveBaseDayOff,
      isAutoDayOff ? 1 : 0,
      isSigner ? 1 : 0,
      partnerId,
      pair_reason || '',
      pair_mode || 'PREFERENCIAL',
      notes || ''
    );

    const newEmpId = Number(result.lastInsertRowid);
    if (partnerId) {
      db.prepare('UPDATE employees SET paired_employee_id = ?, pair_reason = ?, pair_mode = ? WHERE id = ?').run(
        newEmpId,
        pair_reason || 'Folga em Conjunto',
        pair_mode || 'PREFERENCIAL',
        partnerId
      );
    }

    res.json({ id: newEmpId });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Erro ao cadastrar colaborador.' });
  }
});

app.put('/api/employees/:id', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM employees WHERE id = ?').get(id) as RawEmployee | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Colaborador não encontrado.' });
      return;
    }
    const {
      name,
      role,
      primary_sector_id,
      secondary_sector_ids,
      base_day_off_index,
      day_off_auto,
      can_sign,
      paired_employee_id,
      pair_reason,
      pair_mode,
      active,
      notes,
      sync_pair_cycle,
    } = req.body;

    const partnerId = paired_employee_id ? Number(paired_employee_id) : null;
    const baseDayOff = base_day_off_index !== undefined ? Number(base_day_off_index) : existing.base_day_off_index;
    const isAutoDayOff = day_off_auto !== undefined ? (day_off_auto === false || day_off_auto === 0 ? 0 : 1) : (existing.day_off_auto ?? 1);
    const isSigner = can_sign !== undefined ? (can_sign ? 1 : 0) : (existing.can_sign ?? 0);

    // Clear old partner link if changed
    db.prepare("UPDATE employees SET paired_employee_id = NULL, pair_reason = '' WHERE paired_employee_id = ? AND id != ?").run(id, partnerId || 0);

    const nextPrimarySectorId = Number(primary_sector_id ?? existing.primary_sector_id);
    const rawSecIds: number[] = Array.isArray(secondary_sector_ids)
      ? secondary_sector_ids.map(Number)
      : JSON.parse(existing.secondary_sector_ids || '[]');
    const orderedSecondaryIds = Array.from(
      new Set(rawSecIds.filter((sid) => Number.isInteger(sid) && sid > 0 && sid !== nextPrimarySectorId))
    );

    db.prepare(`
      UPDATE employees
      SET name = ?, role = ?, primary_sector_id = ?, secondary_sector_ids = ?,
          base_day_off_index = ?, day_off_auto = ?, can_sign = ?, paired_employee_id = ?, pair_reason = ?, pair_mode = ?,
          shift_type = 'Turno Único', active = ?, notes = ?
      WHERE id = ?
    `).run(
      String(name ?? existing.name).trim(),
      role || existing.role || (isSigner ? 'Escrevente que Assina' : 'Escrevente'),
      nextPrimarySectorId,
      JSON.stringify(orderedSecondaryIds),
      baseDayOff,
      isAutoDayOff,
      isSigner,
      partnerId,
      pair_reason !== undefined ? pair_reason : existing.pair_reason,
      pair_mode || existing.pair_mode || 'PREFERENCIAL',
      active === false ? 0 : 1,
      notes !== undefined ? notes : existing.notes,
      id
    );

    if (partnerId) {
      if (sync_pair_cycle !== false) {
        db.prepare('UPDATE employees SET paired_employee_id = ?, pair_reason = ?, pair_mode = ?, base_day_off_index = ? WHERE id = ?').run(
          id,
          pair_reason || 'Folga em Conjunto',
          pair_mode || 'PREFERENCIAL',
          baseDayOff,
          partnerId
        );
      } else {
        db.prepare('UPDATE employees SET paired_employee_id = ?, pair_reason = ?, pair_mode = ? WHERE id = ?').run(
          id,
          pair_reason || 'Folga em Conjunto',
          pair_mode || 'PREFERENCIAL',
          partnerId
        );
      }
    }

    res.json({ success: true });
  } catch (error: any) {
    console.error('Error updating employee:', error);
    res.status(500).json({ error: error.message || 'Erro ao atualizar colaborador.' });
  }
});

app.delete('/api/employees/:id', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    db.prepare("UPDATE employees SET paired_employee_id = NULL, pair_reason = '' WHERE paired_employee_id = ?").run(id);
    db.prepare('DELETE FROM employees WHERE id = ?').run(id);
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error deleting employee:', error);
    res.status(500).json({ error: error.message || 'Erro ao remover colaborador.' });
  }
});

// 7. Manual / Dynamic Cell Allocation Override (Assign Employee to Assistance, Work, or Day Off)
const ALLOWED_OVERRIDE_STATUSES = new Set(['TRABALHANDO', 'ASSISTENCIA', 'FOLGA_TROCADA', 'FOLGA_CICLO']);

app.post('/api/schedule/override', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const { week_start, day_index, employee_id, status, assigned_sector_id, note } = req.body;
    const weekStart = getMondayOfDate(week_start);
    const dayIdx = Number(day_index);
    const empId = Number(employee_id);

    if (!Number.isInteger(dayIdx) || dayIdx < 0 || dayIdx > 5) {
      res.status(400).json({ error: 'Dia da semana inválido (use 0 a 5, Segunda a Sábado).' });
      return;
    }
    if (!Number.isInteger(empId) || empId <= 0) {
      res.status(400).json({ error: 'Colaborador inválido.' });
      return;
    }
    const cleanStatus = typeof status === 'string' && ALLOWED_OVERRIDE_STATUSES.has(status) ? status : 'TRABALHANDO';

    const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(empId) as RawEmployee | undefined;
    if (!emp) {
      res.status(404).json({ error: 'Colaborador não encontrado.' });
      return;
    }

    let targetSectorId = Number(assigned_sector_id) || emp.primary_sector_id;
    const sectorExists = db.prepare('SELECT id FROM sectors WHERE id = ?').get(targetSectorId);
    if (!sectorExists) {
      targetSectorId = emp.primary_sector_id;
    }

    const isAssistance =
      (cleanStatus === 'ASSISTENCIA' || targetSectorId !== emp.primary_sector_id) &&
      cleanStatus !== 'FOLGA_CICLO' &&
      cleanStatus !== 'FOLGA_TROCADA'
        ? 1
        : 0;
    const finalStatus = isAssistance ? 'ASSISTENCIA' : cleanStatus;
    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 300) : '';

    db.prepare(`
      INSERT INTO schedule_overrides (week_start, day_index, employee_id, status, assigned_sector_id, is_assistance, note)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(week_start, day_index, employee_id)
      DO UPDATE SET status = excluded.status, assigned_sector_id = excluded.assigned_sector_id,
                    is_assistance = excluded.is_assistance, note = excluded.note
    `).run(weekStart, dayIdx, empId, finalStatus, targetSectorId, isAssistance, cleanNote);

    markDateAsScheduled(addDays(weekStart, dayIdx), 'MANUAL');

    res.json({ success: true });
  } catch (error: any) {
    console.error('Error in /api/schedule/override:', error);
    res.status(500).json({ error: error.message || 'Erro ao salvar ajuste manual.' });
  }
});

// 7b. Clear a single manual override so the cell returns to the automatic cycle
app.post('/api/schedule/clear-override', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const { week_start, day_index, employee_id } = req.body;
    const weekStart = getMondayOfDate(week_start);
    const dayIdx = Number(day_index);
    const empId = Number(employee_id);

    if (!Number.isInteger(dayIdx) || dayIdx < 0 || dayIdx > 5 || !Number.isInteger(empId) || empId <= 0) {
      res.status(400).json({ error: 'Parâmetros inválidos para remover ajuste.' });
      return;
    }

    db.prepare('DELETE FROM schedule_overrides WHERE week_start = ? AND day_index = ? AND employee_id = ?').run(
      weekStart,
      dayIdx,
      empId
    );
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Erro ao restaurar célula ao ciclo.' });
  }
});

// 7c. Copy manual overrides from the previous week into the target week
app.post('/api/schedule/copy-previous-week', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const targetWeekStart = getMondayOfDate(req.body.week_start);
    const prevWeekStart = addDays(targetWeekStart, -7);

    const prevOverrides = db.prepare('SELECT * FROM schedule_overrides WHERE week_start = ?').all(prevWeekStart) as {
      day_index: number;
      employee_id: number;
      status: string;
      assigned_sector_id: number;
      is_assistance: number;
      note: string;
    }[];

    if (prevOverrides.length === 0) {
      res.json({ success: true, copied_count: 0, message: 'A semana anterior não possui ajustes manuais para copiar.' });
      return;
    }

    const weekEnd = addDays(targetWeekStart, 5);
    const holidays = db.prepare('SELECT date_str FROM holidays WHERE date_str >= ? AND date_str <= ?').all(targetWeekStart, weekEnd) as { date_str: string }[];
    const holidaySet = new Set(holidays.map((h) => h.date_str));

    let copiedCount = 0;
    const copyTx = db.transaction(() => {
      const upsert = db.prepare(`
        INSERT INTO schedule_overrides (week_start, day_index, employee_id, status, assigned_sector_id, is_assistance, note)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(week_start, day_index, employee_id)
        DO UPDATE SET status = excluded.status, assigned_sector_id = excluded.assigned_sector_id,
                      is_assistance = excluded.is_assistance, note = excluded.note
      `);

      for (const ov of prevOverrides) {
        const targetDate = addDays(targetWeekStart, ov.day_index);
        if (holidaySet.has(targetDate)) continue;
        upsert.run(targetWeekStart, ov.day_index, ov.employee_id, ov.status, ov.assigned_sector_id, ov.is_assistance, ov.note || 'Copiado da semana anterior');
        copiedCount++;
      }
      if (copiedCount > 0) {
        markWeekAsScheduled(targetWeekStart, 'COPIA');
      }
    });

    copyTx();
    res.json({ success: true, copied_count: copiedCount });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Erro ao copiar ajustes da semana anterior.' });
  }
});

// 7d. Quick 2-Click Cell Swap (Supports same-employee day-off move OR cross-employee cell swap)
app.post('/api/schedule/quick-swap-cells', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const { week_start, first, second } = req.body;
    const weekStart = getMondayOfDate(week_start);

    const emp1Id = Number(first?.employee_id);
    const day1 = Number(first?.day_index);
    const emp2Id = Number(second?.employee_id);
    const day2 = Number(second?.day_index);

    if (
      !Number.isInteger(emp1Id) || emp1Id <= 0 ||
      !Number.isInteger(emp2Id) || emp2Id <= 0 ||
      !Number.isInteger(day1) || day1 < 0 || day1 > 5 ||
      !Number.isInteger(day2) || day2 < 0 || day2 > 5
    ) {
      res.status(400).json({ error: 'Células inválidas para troca rápida.' });
      return;
    }

    if (emp1Id === emp2Id && day1 === day2) {
      res.status(400).json({ error: 'Selecione duas células diferentes para realizar a troca.' });
      return;
    }

    const schedule = computeWeekSchedule(weekStart, true);
    const a1 = schedule.assignments.find((a) => a.employee_id === emp1Id && a.day_index === day1);
    const a2 = schedule.assignments.find((a) => a.employee_id === emp2Id && a.day_index === day2);

    if (!a1 || !a2) {
      res.status(404).json({ error: 'Alocações não encontradas na semana informada.' });
      return;
    }
    if (a1.status === 'FERIAS' || a1.status === 'FERIADO' || a2.status === 'FERIAS' || a2.status === 'FERIADO') {
      res.status(400).json({ error: 'Não é possível trocar células em férias ou feriado.' });
      return;
    }

    const upsert = db.prepare(`
      INSERT INTO schedule_overrides (week_start, day_index, employee_id, status, assigned_sector_id, is_assistance, note)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(week_start, day_index, employee_id)
      DO UPDATE SET status = excluded.status, assigned_sector_id = excluded.assigned_sector_id,
                    is_assistance = excluded.is_assistance, note = excluded.note
    `);

    const isOff1 = a1.status === 'FOLGA_CICLO' || a1.status === 'FOLGA_TROCADA';
    const isOff2 = a2.status === 'FOLGA_CICLO' || a2.status === 'FOLGA_TROCADA';

    const swapTx = db.transaction(() => {
      if (emp1Id === emp2Id) {
        // Same employee: swap their assignments between day1 and day2 (e.g. move day off from Tue to Thu)
        const statusForDay1 = isOff2 ? 'FOLGA_TROCADA' : a2.status === 'ASSISTENCIA' ? 'ASSISTENCIA' : 'TRABALHANDO';
        const sectorForDay1 = isOff2 ? a1.primary_sector_id : a2.assigned_sector_id;
        const assistForDay1 = !isOff2 && sectorForDay1 !== a1.primary_sector_id ? 1 : 0;

        const statusForDay2 = isOff1 ? 'FOLGA_TROCADA' : a1.status === 'ASSISTENCIA' ? 'ASSISTENCIA' : 'TRABALHANDO';
        const sectorForDay2 = isOff1 ? a2.primary_sector_id : a1.assigned_sector_id;
        const assistForDay2 = !isOff1 && sectorForDay2 !== a2.primary_sector_id ? 1 : 0;

        upsert.run(weekStart, day1, emp1Id, statusForDay1, sectorForDay1, assistForDay1, `Troca rápida com ${DAY_SHORT[day2]}`);
        upsert.run(weekStart, day2, emp1Id, statusForDay2, sectorForDay2, assistForDay2, `Troca rápida com ${DAY_SHORT[day1]}`);
      } else {
        // Different employees: swap statuses on their selected days (e.g. swap who is off on day1 vs day2)
        const newStatus1Day1 = isOff1 ? 'TRABALHANDO' : 'FOLGA_TROCADA';
        const newStatus2Day2 = isOff2 ? 'TRABALHANDO' : 'FOLGA_TROCADA';

        if (isOff1 !== isOff2) {
          // Classic day-off exchange between Emp1 (on day1) and Emp2 (on day2)
          if (day1 === day2) {
            upsert.run(weekStart, day1, emp1Id, newStatus1Day1, a1.primary_sector_id, 0, `Troca rápida com ${a2.employee_name}`);
            upsert.run(weekStart, day2, emp2Id, newStatus2Day2, a2.primary_sector_id, 0, `Troca rápida com ${a1.employee_name}`);
          } else {
            // If emp1 is off on day1 and emp2 is working on day2 -> swap emp1's off to day2 and emp2's off to day1
            const emp1OffDay = isOff1 ? day1 : day2;
            const emp1WorkDay = isOff1 ? day2 : day1;
            upsert.run(weekStart, emp1OffDay, emp1Id, 'TRABALHANDO', a1.primary_sector_id, 0, `Troca rápida com ${a2.employee_name}`);
            upsert.run(weekStart, emp1WorkDay, emp1Id, 'FOLGA_TROCADA', a1.primary_sector_id, 0, `Folga trocada com ${a2.employee_name}`);
            upsert.run(weekStart, emp1OffDay, emp2Id, 'FOLGA_TROCADA', a2.primary_sector_id, 0, `Folga trocada com ${a1.employee_name}`);
            upsert.run(weekStart, emp1WorkDay, emp2Id, 'TRABALHANDO', a2.primary_sector_id, 0, `Troca rápida com ${a1.employee_name}`);
          }
        } else if (isOff1 && isOff2 && day1 !== day2) {
          // Both selected cells are each person's day off -> full 2-person day-off exchange!
          upsert.run(weekStart, day1, emp1Id, 'TRABALHANDO', a1.primary_sector_id, 0, `Trabalhando por troca com ${a2.employee_name}`);
          upsert.run(weekStart, day2, emp1Id, 'FOLGA_TROCADA', a1.primary_sector_id, 0, `Folga trocada com ${a2.employee_name}`);
          upsert.run(weekStart, day2, emp2Id, 'TRABALHANDO', a2.primary_sector_id, 0, `Trabalhando por troca com ${a1.employee_name}`);
          upsert.run(weekStart, day1, emp2Id, 'FOLGA_TROCADA', a2.primary_sector_id, 0, `Folga trocada com ${a1.employee_name}`);

          db.prepare(`
            INSERT INTO swap_logs (week_start, requester_id, target_id, requester_old_day, target_old_day, reason, impact_analysis)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `).run(
            weekStart,
            emp1Id,
            emp2Id,
            day1,
            day2,
            'Troca direta em 2 cliques no quadro da semana',
            a1.primary_sector_id === a2.primary_sector_id
              ? 'Permuta intra-setorial direta pelo gestor.'
              : 'Permuta intersetorial direta pelo gestor.'
          );
        } else {
          // Both working: swap assigned sectors on those cells
          const sec1New = a2.assigned_sector_id;
          const sec2New = a1.assigned_sector_id;
          upsert.run(weekStart, day1, emp1Id, sec1New !== a1.primary_sector_id ? 'ASSISTENCIA' : 'TRABALHANDO', sec1New, sec1New !== a1.primary_sector_id ? 1 : 0, `Troca de posto com ${a2.employee_name}`);
          upsert.run(weekStart, day2, emp2Id, sec2New !== a2.primary_sector_id ? 'ASSISTENCIA' : 'TRABALHANDO', sec2New, sec2New !== a2.primary_sector_id ? 1 : 0, `Troca de posto com ${a1.employee_name}`);
        }
      }
      markDateAsScheduled(addDays(weekStart, day1), 'MANUAL');
      markDateAsScheduled(addDays(weekStart, day2), 'MANUAL');
    });

    swapTx();
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error in /api/schedule/quick-swap-cells:', error);
    res.status(500).json({ error: error.message || 'Erro ao executar troca rápida.' });
  }
});

// 7e. Monthly Schedule Computation (Returns all Mon..Sat days of a calendar month + weekly schedules + monthly KPIs)
const MONTH_NAMES_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];
const WEEKDAY_TINY_PT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function computeMonthSchedule(rawYearInput?: number, rawMonthInput?: number, ignoreScheduledGate = false) {
  const year =
    Number.isInteger(rawYearInput) && (rawYearInput as number) >= 2020 && (rawYearInput as number) <= 2100
      ? (rawYearInput as number)
      : 2026;
  const month =
    Number.isInteger(rawMonthInput) && (rawMonthInput as number) >= 1 && (rawMonthInput as number) <= 12
      ? (rawMonthInput as number)
      : 11;

  const firstDay = new Date(Date.UTC(year, month - 1, 1, 12, 0, 0));
  const lastDay = new Date(Date.UTC(year, month, 0, 12, 0, 0));
  const monthStart = formatISODate(firstDay);
  const monthEnd = formatISODate(lastDay);

  // Collect every unique week_start (Monday) that contains at least one Mon..Sat day in this month
  const weekStartSet = new Set<string>();
  const monthDaysRaw: { date_str: string; day_of_month: number; day_index: number; week_start: string }[] = [];

  const totalDaysInMonth = lastDay.getUTCDate();
  for (let d = 1; d <= totalDaysInMonth; d++) {
    const dt = new Date(Date.UTC(year, month - 1, d, 12, 0, 0));
    const utcDay = dt.getUTCDay(); // 0=Sun, 1=Mon..6=Sat
    if (utcDay === 0) continue; // Notary office operates Mon..Sat
    const dateStr = formatISODate(dt);
    const dayIndex = utcDay - 1; // 0=Mon..5=Sat
    const wkStart = getMondayOfDate(dateStr);
    weekStartSet.add(wkStart);
    monthDaysRaw.push({
      date_str: dateStr,
      day_of_month: d,
      day_index: dayIndex,
      week_start: wkStart,
    });
  }

  const sortedWeekStarts = Array.from(weekStartSet).sort();
  const weekScheduleMap = new Map<string, ReturnType<typeof computeWeekSchedule>>();
  const weeks = sortedWeekStarts.map((wkStart) => {
    const sched = computeWeekSchedule(wkStart, true, ignoreScheduledGate);
    weekScheduleMap.set(wkStart, sched);
    return {
      week_start: sched.week_start,
      week_end: sched.week_end,
      week_label: `${sched.week_start.slice(8, 10)}/${sched.week_start.slice(5, 7)} a ${sched.week_end.slice(8, 10)}/${sched.week_end.slice(5, 7)}`,
      cycle_step_label: sched.cycle_step_label,
      schedule: sched,
    };
  });

  const days = monthDaysRaw.map((md) => {
    const sched = weekScheduleMap.get(md.week_start)!;
    const dayMeta = sched.days[md.day_index];
    return {
      date_str: md.date_str,
      day_of_month: md.day_of_month,
      day_index: md.day_index,
      week_start: md.week_start,
      short_weekday: WEEKDAY_TINY_PT[md.day_index],
      is_holiday: Boolean(dayMeta?.is_holiday),
      holiday_name: dayMeta?.holiday_name || null,
      is_scheduled: Boolean(dayMeta?.is_scheduled),
    };
  });

  // Aggregate monthly summary strictly across days belonging to this calendar month
  const monthDateSet = new Set(days.map((d) => d.date_str));
  let totalAssistances = 0;
  let totalCriticalSlots = 0;
  let totalMissingSignerSlots = 0;
  let totalWarningSlots = 0;
  let totalOverrides = 0;
  let totalMetricSlots = 0;

  for (const w of weeks) {
    for (const a of w.schedule.assignments) {
      if (!monthDateSet.has(a.date_str)) continue;
      if (a.is_assistance) totalAssistances++;
      if (a.is_override) totalOverrides++;
    }
    for (const m of w.schedule.sector_metrics) {
      if (!monthDateSet.has(m.date_str) || m.is_holiday || m.status === 'SEM_ESCALA') continue;
      totalMetricSlots++;
      if (m.status === 'CRITICO') totalCriticalSlots++;
      if (m.status === 'ATENCAO') totalWarningSlots++;
      if (m.missing_signer) totalMissingSignerSlots++;
    }
  }

  const totalHolidays = days.filter((d) => d.is_holiday).length;
  const openWorkdays = days.length - totalHolidays;
  const scheduledDays = days.filter((d) => !d.is_holiday && d.is_scheduled).length;
  const healthySlots = totalMetricSlots - totalCriticalSlots - totalWarningSlots * 0.35;
  const overallHealthPct =
    totalMetricSlots === 0 ? 100 : Math.max(0, Math.min(100, Math.round((healthySlots / totalMetricSlots) * 100)));

  return {
    year,
    month,
    month_label: `${MONTH_NAMES_PT[month - 1]} ${year}`,
    month_start: monthStart,
    month_end: monthEnd,
    days,
    weeks,
    summary: {
      total_workdays: days.length,
      open_workdays: openWorkdays,
      scheduled_days: scheduledDays,
      is_scheduled: scheduledDays > 0,
      total_holidays: totalHolidays,
      total_assistances: totalAssistances,
      total_critical_slots: totalCriticalSlots,
      total_missing_signer_slots: totalMissingSignerSlots,
      total_overrides: totalOverrides,
      overall_health_pct: overallHealthPct,
    },
  };
}

app.get('/api/schedule/month', (req: Request, res: Response) => {
  try {
    const rawYear = parseInt(String(req.query.year || ''), 10);
    const rawMonth = parseInt(String(req.query.month || ''), 10);
    const result = computeMonthSchedule(rawYear, rawMonth);
    res.json(result);
  } catch (error: any) {
    console.error('Error in /api/schedule/month:', error);
    res.status(500).json({ error: error.message || 'Erro ao calcular escala mensal.' });
  }
});

// Reset week overrides back to pure cycle + auto-assistance (and ensure week is scheduled)
app.post('/api/schedule/reset-week', verifyAdminPassword, (req: Request, res: Response) => {
  const weekStart = getMondayOfDate(req.body.week_start);
  const resetTx = db.transaction(() => {
    db.prepare('DELETE FROM schedule_overrides WHERE week_start = ?').run(weekStart);
    markWeekAsScheduled(weekStart, 'SEMANAL');
  });
  resetTx();
  res.json({ success: true });
});

// 7e-1. Explicitly Generate/Command Weekly Schedule (Activates the week using cyclic rules + auto-assistance)
app.post('/api/schedule/generate-week', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const weekStart = getMondayOfDate(req.body.week_start);
    const tx = db.transaction(() => {
      markWeekAsScheduled(weekStart, 'SEMANAL');
    });
    tx();
    const weekEnd = addDays(weekStart, 5);
    res.json({
      success: true,
      week_start: weekStart,
      week_end: weekEnd,
      message: `Escala da semana (${weekStart.slice(8, 10)}/${weekStart.slice(5, 7)} a ${weekEnd.slice(8, 10)}/${weekEnd.slice(5, 7)}) gerada com sucesso.`,
    });
  } catch (error: any) {
    console.error('Error in /api/schedule/generate-week:', error);
    res.status(500).json({ error: error.message || 'Erro ao gerar escala da semana.' });
  }
});

// 7e-2. Explicitly Generate/Command Monthly Schedule (Activates all Mon..Sat dates of the selected month)
app.post('/api/schedule/generate-month', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const year = parseInt(String(req.body.year || ''), 10);
    const month = parseInt(String(req.body.month || ''), 10);
    if (!Number.isInteger(year) || year < 2020 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
      res.status(400).json({ error: 'Informe um mês e ano válidos para gerar a escala mensal.' });
      return;
    }
    let count = 0;
    const tx = db.transaction(() => {
      count = markMonthAsScheduled(year, month, 'MENSAL');
    });
    tx();
    res.json({
      success: true,
      year,
      month,
      scheduled_days: count,
      message: `Escala de ${MONTH_NAMES_PT[month - 1]} ${year} gerada com sucesso (${count} dias).`,
    });
  } catch (error: any) {
    console.error('Error in /api/schedule/generate-month:', error);
    res.status(500).json({ error: error.message || 'Erro ao gerar escala mensal.' });
  }
});

// 7f. Clear Schedule (Overrides + Scheduled Days) by Scope: SEMANAL, MENSAL, PERIODO (date range), or TOTAL
app.post('/api/schedule/clear', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const scope = String(req.body.scope || '').toUpperCase();
    const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

    if (scope === 'SEMANAL') {
      const weekStart = getMondayOfDate(req.body.week_start);
      const weekEnd = addDays(weekStart, 5);
      let clearedOverrides = 0;
      let clearedDays = 0;
      const clearWeekTx = db.transaction(() => {
        clearedOverrides = db.prepare('DELETE FROM schedule_overrides WHERE week_start = ?').run(weekStart).changes;
        clearedDays = db.prepare('DELETE FROM scheduled_days WHERE date_str >= ? AND date_str <= ?').run(weekStart, weekEnd).changes;
      });
      clearWeekTx();
      res.json({
        success: true,
        scope,
        cleared_overrides: clearedOverrides,
        cleared_days: clearedDays,
        message: `Escala da semana (${weekStart.slice(8, 10)}/${weekStart.slice(5, 7)} a ${weekEnd.slice(8, 10)}/${weekEnd.slice(5, 7)}) limpa por completo. Só voltará a aparecer quando você gerar novamente.`,
      });
      return;
    }

    if (scope === 'MENSAL') {
      const year = parseInt(String(req.body.year || ''), 10);
      const month = parseInt(String(req.body.month || ''), 10);
      if (!Number.isInteger(year) || year < 2020 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
        res.status(400).json({ error: 'Informe um mês e ano válidos para limpar a escala mensal.' });
        return;
      }
      const firstDay = new Date(Date.UTC(year, month - 1, 1, 12, 0, 0));
      const lastDayObj = new Date(Date.UTC(year, month, 0, 12, 0, 0));
      const monthStart = formatISODate(firstDay);
      const monthEnd = formatISODate(lastDayObj);
      const lastDay = lastDayObj.getUTCDate();
      let cleared = 0;
      let clearedDays = 0;
      const clearMonthTx = db.transaction(() => {
        const delStmt = db.prepare('DELETE FROM schedule_overrides WHERE week_start = ? AND day_index = ?');
        for (let d = 1; d <= lastDay; d++) {
          const dt = new Date(Date.UTC(year, month - 1, d, 12, 0, 0));
          const utcDay = dt.getUTCDay();
          if (utcDay === 0) continue; // Sunday
          const dateStr = formatISODate(dt);
          const wkStart = getMondayOfDate(dateStr);
          const dayIdx = utcDay - 1;
          cleared += delStmt.run(wkStart, dayIdx).changes;
        }
        clearedDays = db.prepare('DELETE FROM scheduled_days WHERE date_str >= ? AND date_str <= ?').run(monthStart, monthEnd).changes;
      });
      clearMonthTx();
      res.json({
        success: true,
        scope,
        cleared_overrides: cleared,
        cleared_days: clearedDays,
        message: `Escala de ${MONTH_NAMES_PT[month - 1]} ${year} limpa por completo. Só voltará a aparecer quando você comandar a geração.`,
      });
      return;
    }

    if (scope === 'PERIODO') {
      const startDate = String(req.body.start_date || '').trim();
      const endDate = String(req.body.end_date || '').trim();
      if (!isoDateRegex.test(startDate) || !isoDateRegex.test(endDate)) {
        res.status(400).json({ error: 'Informe data inicial e data final válidas (AAAA-MM-DD).' });
        return;
      }
      const dStart = parseISODate(startDate);
      const dEnd = parseISODate(endDate);
      if (dStart.getTime() > dEnd.getTime()) {
        res.status(400).json({ error: 'A data inicial deve ser anterior ou igual à data final.' });
        return;
      }
      const spanDays = Math.round((dEnd.getTime() - dStart.getTime()) / (24 * 60 * 60 * 1000)) + 1;
      if (spanDays > 1096) {
        res.status(400).json({ error: 'Selecione um período de no máximo 3 anos por vez.' });
        return;
      }
      let cleared = 0;
      let clearedDays = 0;
      const clearPeriodTx = db.transaction(() => {
        const delStmt = db.prepare('DELETE FROM schedule_overrides WHERE week_start = ? AND day_index = ?');
        for (let offset = 0; offset < spanDays; offset++) {
          const dt = new Date(dStart.getTime() + offset * 24 * 60 * 60 * 1000);
          const utcDay = dt.getUTCDay();
          if (utcDay === 0) continue;
          const dateStr = formatISODate(dt);
          const wkStart = getMondayOfDate(dateStr);
          const dayIdx = utcDay - 1;
          cleared += delStmt.run(wkStart, dayIdx).changes;
        }
        clearedDays = db.prepare('DELETE FROM scheduled_days WHERE date_str >= ? AND date_str <= ?').run(startDate, endDate).changes;
      });
      clearPeriodTx();
      res.json({
        success: true,
        scope,
        cleared_overrides: cleared,
        cleared_days: clearedDays,
        message: `Escala do período ${startDate.split('-').reverse().join('/')} a ${endDate.split('-').reverse().join('/')} limpa por completo.`,
      });
      return;
    }

    if (scope === 'TOTAL') {
      const resetCycleAndSwaps = Boolean(req.body.reset_cycle_and_swaps);
      let cleared = 0;
      let clearedDays = 0;
      const clearAllTx = db.transaction(() => {
        cleared = db.prepare('DELETE FROM schedule_overrides').run().changes;
        clearedDays = db.prepare('DELETE FROM scheduled_days').run().changes;
        if (resetCycleAndSwaps) {
          db.prepare('DELETE FROM swap_logs').run();
          setSetting('cycle_offset_adjust', '0');
        }
      });
      clearAllTx();
      res.json({
        success: true,
        scope,
        cleared_overrides: cleared,
        cleared_days: clearedDays,
        message: resetCycleAndSwaps
          ? `Escala total e histórico de trocas limpos. Pessoas, setores, férias e feriados foram preservados — gere a escala quando desejar.`
          : `Escala total limpa. Pessoas, setores, férias e feriados foram preservados — gere a escala quando desejar.`,
      });
      return;
    }

    res.status(400).json({ error: 'Tipo de limpeza inválido. Use SEMANAL, MENSAL, PERIODO ou TOTAL.' });
  } catch (error: any) {
    console.error('Error in /api/schedule/clear:', error);
    res.status(500).json({ error: error.message || 'Erro ao limpar escala.' });
  }
});

// 8. Automatic Shift / Day-Off Swap Finder & Executor
app.get('/api/schedule/swap-candidates', (req: Request, res: Response) => {
  try {
    const weekStart = getMondayOfDate(req.query.week_start as string);
    const requesterId = Number(req.query.employee_id);
    const desiredDayOff = req.query.desired_day_off !== undefined ? Number(req.query.desired_day_off) : undefined;

    const schedule = computeWeekSchedule(weekStart, true);
    const employees = getAllEmployees().filter((e) => e.active);
    const sectors = getAllSectors();
    const sectorById = new Map(sectors.map((s) => [s.id, s]));

    const requester = employees.find((e) => e.id === requesterId);
    if (!requester) {
      res.json({ candidates: [] });
      return;
    }

    const reqOffAssignment = schedule.assignments.find(
      (a) => a.employee_id === requesterId && (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA')
    );
    const reqCurrentDayOff = reqOffAssignment ? reqOffAssignment.day_index : getCyclicDayOff(requester.base_day_off_index, schedule.week_offset);

    const candidates: any[] = [];

    for (const target of employees) {
      if (target.id === requester.id) continue;

      const targetOnVac = schedule.assignments.some((a) => a.employee_id === target.id && a.status === 'FERIAS');
      if (targetOnVac) continue;

      const tgtOffAssignment = schedule.assignments.find(
        (a) => a.employee_id === target.id && (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA')
      );
      const tgtCurrentDayOff = tgtOffAssignment ? tgtOffAssignment.day_index : getCyclicDayOff(target.base_day_off_index, schedule.week_offset);

      if (tgtCurrentDayOff === reqCurrentDayOff) continue;
      if (desiredDayOff !== undefined && tgtCurrentDayOff !== desiredDayOff) continue;

      const sameSector = target.primary_sector_id === requester.primary_sector_id;
      const targetPrioForRequester = target.secondary_sector_ids.indexOf(requester.primary_sector_id);
      const requesterPrioForTarget = requester.secondary_sector_ids.indexOf(target.primary_sector_id);
      const canTargetCoverRequester = sameSector || targetPrioForRequester !== -1;
      const canRequesterCoverTarget = sameSector || requesterPrioForTarget !== -1;

      if (!canTargetCoverRequester && !canRequesterCoverTarget) continue;

      let score = 50;
      const reasons: string[] = [];
      let impactLevel: 'ZERO_IMPACTO' | 'BAIXO_IMPACTO' | 'REQUER_ASSISTENCIA' = 'BAIXO_IMPACTO';

      if (sameSector) {
        score += 45;
        reasons.push('Mesmo setor principal (substituição direta 1:1 sem perda de efetivo)');
        impactLevel = 'ZERO_IMPACTO';
      } else if (canTargetCoverRequester && canRequesterCoverTarget) {
        const prioBonus = Math.max(0, 12 - (targetPrioForRequester + requesterPrioForTarget) * 3);
        score += 30 + prioBonus;
        reasons.push(
          `Polivalência mútua (${targetPrioForRequester + 1}ª ajuda de ${target.name.split(' ')[0]} · ${requesterPrioForTarget + 1}ª ajuda de ${requester.name.split(' ')[0]})`
        );
        impactLevel = 'BAIXO_IMPACTO';
      } else {
        const activePrio = targetPrioForRequester !== -1 ? targetPrioForRequester + 1 : requesterPrioForTarget + 1;
        const prioBonus = Math.max(0, 8 - (activePrio - 1) * 2);
        score += 12 + prioBonus;
        reasons.push(`Cobertura via assistência intersetorial (${activePrio}ª prioridade de ajuda)`);
        impactLevel = 'REQUER_ASSISTENCIA';
      }

      if (requester.paired_employee_id) {
        const partnerOff = schedule.assignments.find(
          (a) => a.employee_id === requester.paired_employee_id && (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA')
        );
        if (partnerOff && partnerOff.day_index === tgtCurrentDayOff) {
          score += 20;
          reasons.push('Permite folga em conjunto com seu par preferencial');
        }
      }

      // Signer coverage check: if requester signs for a sector requiring a signer, check impact on tgtCurrentDayOff
      const reqSector = sectorById.get(requester.primary_sector_id);
      if (requester.can_sign && reqSector?.requires_signer) {
        const otherSignersOnTgtDay = schedule.assignments.filter(
          (a) =>
            a.day_index === tgtCurrentDayOff &&
            a.assigned_sector_id === requester.primary_sector_id &&
            a.employee_id !== requester.id &&
            a.can_sign &&
            (a.status === 'TRABALHANDO' || a.status === 'ASSISTENCIA')
        ).length;

        if (target.can_sign) {
          score += 15;
          reasons.push('Mantém escrevente que assina no setor (ambos assinam)');
        } else if (otherSignersOnTgtDay === 0) {
          score -= 35;
          impactLevel = 'REQUER_ASSISTENCIA';
          reasons.push('Atenção: requer cobertura de escrevente que assina neste dia');
        }
      }

      const tgtSector = sectorById.get(target.primary_sector_id);
      candidates.push({
        target_employee_id: target.id,
        target_employee_name: target.name,
        target_sector_id: target.primary_sector_id,
        target_sector_name: tgtSector?.name || '',
        target_current_day_off: tgtCurrentDayOff,
        requester_current_day_off: reqCurrentDayOff,
        compatibility_score: Math.max(10, Math.min(100, score)),
        reason: reasons.join(' · '),
        impact_level: impactLevel,
      });
    }

    candidates.sort((a, b) => b.compatibility_score - a.compatibility_score);
    res.json({ candidates });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/schedule/execute-swap', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const { week_start, requester_id, target_id, reason } = req.body;
    const weekStart = getMondayOfDate(week_start);
    const schedule = computeWeekSchedule(weekStart, false);
    const employees = getAllEmployees();

    const requester = employees.find((e) => e.id === Number(requester_id));
    const target = employees.find((e) => e.id === Number(target_id));
    if (!requester || !target) {
      res.status(404).json({ error: 'Colaboradores para troca não encontrados.' });
      return;
    }

    const reqOff = schedule.assignments.find(
      (a) => a.employee_id === requester.id && (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA')
    );
    const tgtOff = schedule.assignments.find(
      (a) => a.employee_id === target.id && (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA')
    );

    const reqOldDay = reqOff ? reqOff.day_index : getCyclicDayOff(requester.base_day_off_index, schedule.week_offset);
    const tgtOldDay = tgtOff ? tgtOff.day_index : getCyclicDayOff(target.base_day_off_index, schedule.week_offset);

    const upsertOverride = db.prepare(`
      INSERT INTO schedule_overrides (week_start, day_index, employee_id, status, assigned_sector_id, is_assistance, note)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(week_start, day_index, employee_id)
      DO UPDATE SET status = excluded.status, assigned_sector_id = excluded.assigned_sector_id,
                    is_assistance = excluded.is_assistance, note = excluded.note
    `);

    const sameSector = requester.primary_sector_id === target.primary_sector_id;

    upsertOverride.run(
      weekStart,
      reqOldDay,
      requester.id,
      sameSector ? 'TRABALHANDO' : 'ASSISTENCIA',
      sameSector ? requester.primary_sector_id : (requester.secondary_sector_ids.includes(target.primary_sector_id) ? target.primary_sector_id : requester.primary_sector_id),
      sameSector ? 0 : 1,
      `Trabalhando por troca de folga com ${target.name}`
    );

    upsertOverride.run(
      weekStart,
      reqOldDay,
      target.id,
      'FOLGA_TROCADA',
      target.primary_sector_id,
      0,
      `Folga trocada com ${requester.name} (original: ${DAY_SHORT[tgtOldDay]})`
    );

    upsertOverride.run(
      weekStart,
      tgtOldDay,
      requester.id,
      'FOLGA_TROCADA',
      requester.primary_sector_id,
      0,
      `Folga trocada com ${target.name} (original: ${DAY_SHORT[reqOldDay]})`
    );

    upsertOverride.run(
      weekStart,
      tgtOldDay,
      target.id,
      sameSector ? 'TRABALHANDO' : 'ASSISTENCIA',
      sameSector ? target.primary_sector_id : (target.secondary_sector_ids.includes(requester.primary_sector_id) ? requester.primary_sector_id : target.primary_sector_id),
      sameSector ? 0 : 1,
      `Trabalhando por troca de folga com ${requester.name}`
    );

    const impactAnalysis = sameSector
      ? 'Permuta intra-setorial com impacto zero na lotação diária.'
      : 'Permuta intersetorial com cobertura cruzada automática.';

    db.prepare(`
      INSERT INTO swap_logs (week_start, requester_id, target_id, requester_old_day, target_old_day, reason, impact_analysis)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      weekStart,
      requester.id,
      target.id,
      reqOldDay,
      tgtOldDay,
      reason || 'Troca operacional solicitada',
      impactAnalysis
    );

    markWeekAsScheduled(weekStart, 'MANUAL');

    res.json({ success: true, impact_analysis: impactAnalysis });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// 9. Vacations CRUD + Conflict Check
app.post('/api/vacations', verifyAdminPassword, (req: Request, res: Response) => {
  const { employee_id, start_date, end_date, type, status, substitute_employee_id, notes } = req.body;
  if (!employee_id || !start_date || !end_date) {
    res.status(400).json({ error: 'Colaborador, data inicial e data final são obrigatórios.' });
    return;
  }
  const result = db.prepare(`
    INSERT INTO vacations (employee_id, start_date, end_date, type, status, substitute_employee_id, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    Number(employee_id),
    start_date,
    end_date,
    type || 'FERIAS_REGULAMENTARES',
    status || 'PLANEJADA',
    substitute_employee_id ? Number(substitute_employee_id) : null,
    notes || ''
  );
  res.json({ id: result.lastInsertRowid });
});

app.delete('/api/vacations/:id', verifyAdminPassword, (req: Request, res: Response) => {
  db.prepare('DELETE FROM vacations WHERE id = ?').run(Number(req.params.id));
  res.json({ success: true });
});

// 9b. Holidays CRUD (Days when the Notary Office is Closed)
const ALLOWED_HOLIDAY_TYPES = new Set([
  'FERIADO_NACIONAL',
  'FERIADO_MUNICIPAL',
  'RECESSO_FORENSE',
  'PONTO_FACULTATIVO',
]);

app.post('/api/holidays', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const { date_str, name, type, notes } = req.body;
    const cleanDate = typeof date_str === 'string' ? date_str.trim() : '';
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 140) : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) || !cleanName) {
      res.status(400).json({ error: 'Informe uma data válida (AAAA-MM-DD) e o nome do feriado/fechamento.' });
      return;
    }
    const cleanType = typeof type === 'string' && ALLOWED_HOLIDAY_TYPES.has(type) ? type : 'FERIADO_MUNICIPAL';
    const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 300) : 'Serventia fechada';

    const result = db.prepare(`
      INSERT INTO holidays (date_str, name, type, notes)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(date_str) DO UPDATE SET name = excluded.name, type = excluded.type, notes = excluded.notes
    `).run(cleanDate, cleanName, cleanType, cleanNotes);

    res.json({ id: result.lastInsertRowid, success: true });
  } catch (error: any) {
    console.error('Error saving holiday:', error);
    res.status(500).json({ error: error.message || 'Erro ao salvar feriado.' });
  }
});

app.delete('/api/holidays/:id', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID de feriado inválido.' });
      return;
    }
    db.prepare('DELETE FROM holidays WHERE id = ?').run(id);
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Erro ao excluir feriado.' });
  }
});

// 10. Gemini AI Intelligent Initial & Weekly Distribution Endpoint
app.post('/api/ai/optimize-schedule', verifyAdminPassword, async (req: Request, res: Response) => {
  try {
    const weekStart = getMondayOfDate(req.body.week_start);
    const applyChanges = req.body.apply_changes !== false;
    const customGoal = req.body.custom_goal || 'Distribuir os dias base de folga (Segunda a Sábado) para que nenhum setor fique desfalcado, manter duplas folgando juntas e alocar assistências intersetoriais onde necessário.';

    const sectors = getAllSectors();
    const employees = getAllEmployees().filter((e) => e.active);

    if (employees.length === 0) {
      res.status(400).json({
        error: 'Nenhum colaborador cadastrado ainda. Cadastre as pessoas na aba "Equipe & Setores" para que a IA possa fazer a primeira organização da escala.',
      });
      return;
    }

    const currentSchedule = computeWeekSchedule(weekStart, true, true);

    const apiKey = getServerGeminiApiKey();
    if (!apiKey) {
      res.status(500).json({
        error:
          'Chave GEMINI_API_KEY não configurada no servidor. Na VPS, defina GEMINI_API_KEY=... no arquivo .env da pasta da aplicação e reinicie o PM2 (ou configure em Settings > Secrets no AI Studio).',
      });
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const sectorByIdForAi = new Map(sectors.map((s) => [s.id, s]));
    const weekEnd = addDays(weekStart, 5);

    // Build history from the previous 4 weeks so the AI observes prior schedules & distributes Mon–Sat days off fairly
    const previousWeeksSchedules = [4, 3, 2, 1].map((weeksBack) => {
      const prevWk = addDays(weekStart, -7 * weeksBack);
      return computeWeekSchedule(prevWk, true);
    });

    const historicoSemanasAnteriores = employees.map((emp) => {
      const folgasRecentes: { semana: string; day_index: number; dia: string }[] = [];
      let assistenciasRecentes = 0;
      for (const prevSched of previousWeeksSchedules) {
        const empAssigns = prevSched.assignments.filter((a) => a.employee_id === emp.id);
        const offCell = empAssigns.find((a) => a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA');
        if (offCell) {
          folgasRecentes.push({
            semana: prevSched.week_start,
            day_index: offCell.day_index,
            dia: DAY_SHORT[offCell.day_index],
          });
        }
        assistenciasRecentes += empAssigns.filter((a) => a.is_assistance).length;
      }
      const lastOff = folgasRecentes[folgasRecentes.length - 1];
      const expectedNextDayOff = lastOff ? (lastOff.day_index + 1) % 6 : getCyclicDayOff(emp.base_day_off_index, currentSchedule.week_offset);
      return {
        employee_id: emp.id,
        nome: emp.name,
        folgas_ultimas_4_semanas: folgasRecentes,
        folga_semana_imediatamente_anterior: lastOff ? `${lastOff.dia} (índice ${lastOff.day_index})` : 'Sem histórico anterior',
        proximo_dia_folga_esperado_seg_a_sab: `${DAY_SHORT[expectedNextDayOff]} (índice ${expectedNextDayOff})`,
        proximo_dia_folga_esperado_index: expectedNextDayOff,
        assistencias_ultimas_4_semanas: assistenciasRecentes,
      };
    });

    // Capture ALL vacation days in this week (including partial-week vacations starting mid-week!)
    const feriasDetalhadasNaSemana = employees
      .map((emp) => {
        const vacDays = currentSchedule.assignments
          .filter((a) => a.employee_id === emp.id && a.status === 'FERIAS')
          .map((a) => ({ day_index: a.day_index, dia: DAY_SHORT[a.day_index], data: a.date_str }));
        if (vacDays.length === 0) return null;
        return {
          employee_id: emp.id,
          nome: emp.name,
          setor_id: emp.primary_sector_id,
          setor_nome: sectorByIdForAi.get(emp.primary_sector_id)?.name || '',
          assina_pelo_setor: emp.can_sign,
          dias_em_ferias_na_semana: vacDays,
        };
      })
      .filter(Boolean);

    const promptContext = {
      semana_inicio: weekStart,
      semana_fim: weekEnd,
      week_offset: currentSchedule.week_offset,
      etapa_ciclo: currentSchedule.cycle_step_label,
      objetivo_gestor: customGoal,
      setores: sectors.map((s) => ({
        id: s.id,
        nome: s.name,
        sigla: s.code,
        minimo_diario: s.min_daily_staff,
        ideal_diario: s.ideal_daily_staff,
        exige_escrevente_que_assina: s.requires_signer,
      })),
      colaboradores: employees.map((e) => ({
        id: e.id,
        nome: e.name,
        setor_principal_id: e.primary_sector_id,
        setor_principal_nome: sectorByIdForAi.get(e.primary_sector_id)?.name || '',
        setores_assistencia_secundaria_ids: e.secondary_sector_ids,
        setores_assistencia_por_ordem_prioridade: e.secondary_sector_ids.map((sid, idx) => ({
          ordem_prioridade: idx + 1,
          label_prioridade: `${idx + 1}ª Ajuda`,
          sector_id: sid,
          setor_nome: sectorByIdForAi.get(sid)?.name || '',
        })),
        assina_pelo_setor: e.can_sign,
        dia_folga_definido_pela_ia: e.day_off_auto,
        folga_atual_nesta_semana_index: getCyclicDayOff(e.base_day_off_index, currentSchedule.week_offset),
        folga_atual_nesta_semana_dia: DAY_SHORT[getCyclicDayOff(e.base_day_off_index, currentSchedule.week_offset)],
        par_folga_conjunta_id: e.paired_employee_id,
        motivo_par: e.pair_reason,
        modo_par: e.pair_mode,
      })),
      historico_semanas_anteriores_por_colaborador: historicoSemanasAnteriores,
      colaboradores_em_ferias_nesta_semana: feriasDetalhadasNaSemana,
      feriados_serventia_fechada_nesta_semana: currentSchedule.days
        .filter((d) => d.is_holiday)
        .map((d) => ({ day_index: d.day_index, dia: DAY_SHORT[d.day_index], data: d.date_str, nome: d.holiday_name })),
    };

    const promptText = `Você é um Especialista em Gestão Operacional de Cartórios e Tabelionatos no Brasil (turno único, Segunda a Sábado).
Realize a organização inteligente da escala semanal (${weekStart} a ${weekEnd}) dos colaboradores cadastrados:

1. RESPEITO ABSOLUTO A FÉRIAS E FERIADOS:
   - FERIADOS ('feriados_serventia_fechada_nesta_semana'): A serventia estará FECHADA nesses dias. NUNCA gere alocações de trabalho ou assistência nesses dias e evite desperdiçar a folga rotativa de alguém em dia de feriado se houver outra distribuição equilibrada nos dias abertos.
   - FÉRIAS ('colaboradores_em_ferias_nesta_semana'): NUNCA escale quem está em férias para trabalhar, assinar ou prestar assistência nos dias listados em 'dias_em_ferias_na_semana'. Considere a ausência dessa pessoa para cobrir o setor dela com quem estiver ativo.

2. CONTINUIDADE DAS ESCALAS ANTERIORES & DISTRIBUIÇÃO DE FOLGAS DE SEGUNDA A SÁBADO ('folgas_semana'):
   - Observe atentamente 'historico_semanas_anteriores_por_colaborador' (folgas das últimas 4 semanas e 'proximo_dia_folga_esperado_index').
   - A folga semanal DEVE avançar de forma justa pelos dias da semana de Segunda a Sábado (0=Segunda → 1=Terça → 2=Quarta → 3=Quinta → 4=Sexta → 5=Sábado → volta para 0=Segunda). Evite repetir o mesmo dia da semana de folga da semana imediatamente anterior.
   - Em cada setor, distribua as folgas da equipe de forma espalhada entre Segunda (0) e Sábado (5) para que nunca faltem pessoas no mesmo dia.
   - Informe em 'folgas_semana' o 'dia_folga_nesta_semana' EXATO (0=Segunda a 5=Sábado) que cada colaborador deve folgar NESTA SEMANA (${weekStart}).

3. REGRA OBRIGATÓRIA DE ASSINATURA (PRIORIDADE MÁXIMA):
   - Todo setor com 'exige_escrevente_que_assina: true' DEVE ter pelo menos 1 colaborador com 'assina_pelo_setor: true' trabalhando em TODOS os dias abertos (0=Segunda a 5=Sábado, exceto feriados). NUNCA coloque todos os escreventes que assinam de um setor folgando no mesmo dia. Se um setor ficar sem escrevente que assina (por folga ou férias), aloque em 'alocacoes_recomendadas' (status 'ASSISTENCIA') um colaborador ativo de outro setor com 'assina_pelo_setor: true' e aquele setor em 'setores_assistencia_por_ordem_prioridade' — sem deixar o setor de origem sem assinatura.

4. DUPLAS DE FOLGA CONJUNTA:
   - Se dois colaboradores possuem 'par_folga_conjunta_id' apontando um para o outro, atribua o MESMO 'dia_folga_nesta_semana' para ambos (exceto se ambos forem os únicos escreventes que assinam do mesmo setor).

5. ASSISTÊNCIA INTERSETORIAL COM ORDEM DE PRIORIDADE ('alocacoes_recomendadas'):
   - Respeite rigorosamente 'setores_assistencia_por_ordem_prioridade' (1ª Ajuda → 2ª Ajuda → 3ª Ajuda) e prefira quem teve menos assistências nas últimas 4 semanas. Mencione a prioridade usada na justificativa.

6. Forneça um resumo executivo explicando como as escalas anteriores, férias, feriados, distribuição Segunda–Sábado e prioridades de ajuda foram aplicados.

Dados do Cartório:
${JSON.stringify(promptContext, null, 2)}`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        resumo_executivo: {
          type: Type.STRING,
          description: 'Resumo claro da organização realizada pela IA considerando escalas anteriores, férias, feriados e distribuição de Segunda a Sábado.',
        },
        nivel_risco_semanal: {
          type: Type.STRING,
          description: 'BAIXO, MODERADO ou ALTO',
        },
        folgas_semana: {
          type: Type.ARRAY,
          description: 'Dia de folga exato NESTA SEMANA (0=Segunda a 5=Sábado) para cada colaborador, seguindo a sequência das semanas anteriores.',
          items: {
            type: Type.OBJECT,
            properties: {
              employee_id: {
                type: Type.INTEGER,
              },
              dia_folga_nesta_semana: {
                type: Type.INTEGER,
                description: '0=Segunda, 1=Terça, 2=Quarta, 3=Quinta, 4=Sexta, 5=Sábado',
              },
            },
            required: ['employee_id', 'dia_folga_nesta_semana'],
          },
        },
        alocacoes_recomendadas: {
          type: Type.ARRAY,
          description: 'Lista de alocações dinâmicas de assistência intersetorial na semana (nunca em feriados ou férias).',
          items: {
            type: Type.OBJECT,
            properties: {
              day_index: {
                type: Type.INTEGER,
                description: '0=Segunda a 5=Sábado',
              },
              employee_id: {
                type: Type.INTEGER,
              },
              assigned_sector_id: {
                type: Type.INTEGER,
              },
              status: {
                type: Type.STRING,
                description: 'ASSISTENCIA ou TRABALHANDO',
              },
              justificativa: {
                type: Type.STRING,
              },
            },
            required: ['day_index', 'employee_id', 'assigned_sector_id', 'status', 'justificativa'],
          },
        },
        analise_duplas_e_ferias: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        dicas_operacionais: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ['resumo_executivo', 'nivel_risco_semanal', 'folgas_semana', 'alocacoes_recomendadas', 'analise_duplas_e_ferias', 'dicas_operacionais'],
    };

    // Retry with exponential backoff across free-tier models to handle transient 503 UNAVAILABLE / high-demand spikes
    const candidateModels: { model: string; useLowThinking: boolean }[] = [
      { model: 'gemini-4-hydrogen', useLowThinking: true },
      { model: 'gemini-4-hydrogen', useLowThinking: true },
      { model: 'gemini-3.1-flash-lite', useLowThinking: false },
      { model: 'gemini-4-hydrogen', useLowThinking: true },
    ];

    let responseText = '';
    let lastError: any = null;

    for (let attempt = 0; attempt < candidateModels.length; attempt++) {
      const { model, useLowThinking } = candidateModels[attempt];
      try {
        const response = await ai.models.generateContent({
          model,
          contents: promptText,
          config: {
            ...(useLowThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            responseMimeType: 'application/json',
            responseSchema,
          },
        });
        responseText = (response.text ?? '').trim();
        if (responseText) break;
      } catch (err: any) {
        lastError = err;
        const rawMsg = String(err?.message || err || '');
        const status = Number(err?.status || err?.code || 0);
        const isTransient =
          status === 503 ||
          status === 429 ||
          status === 500 ||
          rawMsg.includes('503') ||
          rawMsg.includes('UNAVAILABLE') ||
          rawMsg.includes('high demand') ||
          rawMsg.includes('overloaded') ||
          rawMsg.includes('RESOURCE_EXHAUSTED');

        if (!isTransient || attempt === candidateModels.length - 1) {
          throw err;
        }
        const backoffMs = 1200 * Math.pow(1.8, attempt);
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }

    if (!responseText && lastError) {
      throw lastError;
    }

    const parsed = JSON.parse(responseText || '{}');

    if (applyChanges) {
      const validEmpIds = new Set(employees.map((e) => e.id));
      const validSecIds = new Set(sectors.map((s) => s.id));
      const weekOffset = currentSchedule.week_offset;

      const applyWeekTx = db.transaction(() => {
        // 1. Mark this week as explicitly scheduled by AI and calibrate base_day_off_index accounting for weekOffset
        markWeekAsScheduled(weekStart, 'IA_SEMANAL');
        const folgasList = Array.isArray(parsed.folgas_semana) ? parsed.folgas_semana : [];
        if (folgasList.length > 0) {
          const updateBaseDay = db.prepare('UPDATE employees SET base_day_off_index = ? WHERE id = ?');
          for (const item of folgasList) {
            const empId = Number(item.employee_id);
            const targetWeekDayOff = Number(item.dia_folga_nesta_semana);
            if (validEmpIds.has(empId) && Number.isInteger(targetWeekDayOff) && targetWeekDayOff >= 0 && targetWeekDayOff <= 5) {
              const calibratedBase = (((targetWeekDayOff - weekOffset) % 6) + 6) % 6;
              updateBaseDay.run(calibratedBase, empId);
            }
          }
          // Clear old overrides for this week so the freshly organized cycle takes effect cleanly
          db.prepare('DELETE FROM schedule_overrides WHERE week_start = ?').run(weekStart);
        }

        // 2. Apply recommended cross-sector assistance allocations (strictly blocking holidays, vacations, and day offs)
        if (Array.isArray(parsed.alocacoes_recomendadas)) {
          const refreshedEmployees = getAllEmployees().filter((e) => e.active);
          const refreshedSchedule = computeWeekSchedule(weekStart, false, true);
          const upsert = db.prepare(`
            INSERT INTO schedule_overrides (week_start, day_index, employee_id, status, assigned_sector_id, is_assistance, note)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(week_start, day_index, employee_id)
            DO UPDATE SET status = excluded.status, assigned_sector_id = excluded.assigned_sector_id,
                          is_assistance = excluded.is_assistance, note = excluded.note
          `);

          for (const rec of parsed.alocacoes_recomendadas) {
            const dayIdx = Number(rec.day_index);
            const empId = Number(rec.employee_id);
            const secId = Number(rec.assigned_sector_id);
            if (Number.isInteger(dayIdx) && dayIdx >= 0 && dayIdx <= 5 && validEmpIds.has(empId) && validSecIds.has(secId)) {
              const emp = refreshedEmployees.find((e) => e.id === empId);
              const currentAssign = refreshedSchedule.assignments.find(
                (a) => a.employee_id === empId && a.day_index === dayIdx
              );
              // Strictly never override holidays, vacations, or cyclic day offs
              if (!emp || !currentAssign || currentAssign.status === 'FERIADO' || currentAssign.status === 'FERIAS' || currentAssign.status === 'FOLGA_CICLO') {
                continue;
              }

              const isAssist = secId !== emp.primary_sector_id || rec.status === 'ASSISTENCIA' ? 1 : 0;
              const finalStatus = isAssist ? 'ASSISTENCIA' : 'TRABALHANDO';
              upsert.run(
                weekStart,
                dayIdx,
                empId,
                finalStatus,
                secId,
                isAssist,
                `[IA] ${String(rec.justificativa || 'Alocação inteligente').slice(0, 260)}`
              );
            }
          }
        }
      });

      applyWeekTx();
    }

    const updatedSchedule = computeWeekSchedule(weekStart, true);

    res.json({
      ai_result: parsed,
      employees: getAllEmployees(),
      schedule: updatedSchedule,
    });
  } catch (error: any) {
    console.error('Gemini AI Optimization Error:', error);
    const rawMsg = String(error?.message || error || '');
    if (rawMsg.includes('503') || rawMsg.includes('UNAVAILABLE') || rawMsg.includes('high demand')) {
      res.status(503).json({
        error: 'O serviço de IA está com alta demanda momentânea mesmo após novas tentativas automáticas. Aguarde alguns segundos e clique novamente em "Executar Distribuição IA".',
      });
      return;
    }
    if (rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({
        error: 'Limite de requisições da IA atingido no momento. Aguarde cerca de 30 segundos ou verifique sua chave em Settings > Secrets.',
      });
      return;
    }
    if (rawMsg.includes('403') || rawMsg.includes('PERMISSION_DENIED') || rawMsg.includes('API_KEY_INVALID')) {
      res.status(403).json({
        error: 'Permissão negada na chave da IA. Verifique a chave configurada no painel Settings > Secrets.',
      });
      return;
    }
    res.status(500).json({
      error: error.message || 'Falha ao consultar a IA Gemini para otimização da escala.',
    });
  }
});

// 10b. Gemini AI Monthly Schedule Builder Considering Previous Month History & Cycle Continuity
app.post('/api/ai/optimize-month', verifyAdminPassword, async (req: Request, res: Response) => {
  try {
    const rawYear = parseInt(String(req.body.year || ''), 10);
    const rawMonth = parseInt(String(req.body.month || ''), 10);
    const targetYear = Number.isInteger(rawYear) && rawYear >= 2020 && rawYear <= 2100 ? rawYear : 2026;
    const targetMonth = Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12 ? rawMonth : 11;
    const considerPrevMonth = req.body.consider_previous_month !== false;
    const customGoal =
      typeof req.body.custom_goal === 'string' && req.body.custom_goal.trim()
        ? req.body.custom_goal.trim().slice(0, 500)
        : 'Considerar o mês anterior para manter a continuidade justa do ciclo de folgas (Seg → Sáb), equilibrar quem mais prestou assistência no mês passado, garantir pelo menos 1 escrevente que assina por dia em cada setor e manter as duplas juntas.';

    const sectors = getAllSectors();
    const employees = getAllEmployees().filter((e) => e.active);

    if (employees.length === 0) {
      res.status(400).json({
        error: 'Nenhum colaborador cadastrado ainda. Cadastre as pessoas na aba "Cadastro: Pessoas & Setores" para que a IA possa montar a escala mensal.',
      });
      return;
    }

    const apiKey = getServerGeminiApiKey();
    if (!apiKey) {
      res.status(500).json({
        error:
          'Chave GEMINI_API_KEY não configurada no servidor. Na VPS, defina GEMINI_API_KEY=... no arquivo .env da pasta da aplicação e reinicie o PM2 (ou configure em Settings > Secrets no AI Studio).',
      });
      return;
    }

    // 1. Compute Previous Month Schedule & Per-Employee History
    const prevDate = new Date(Date.UTC(targetYear, targetMonth - 2, 1, 12, 0, 0));
    const prevYear = prevDate.getUTCFullYear();
    const prevMonth = prevDate.getUTCMonth() + 1;
    const prevMonthSchedule = computeMonthSchedule(prevYear, prevMonth, false);
    const targetMonthSchedule = computeMonthSchedule(targetYear, targetMonth, true);

    const prevMonthDateSet = new Set(prevMonthSchedule.days.map((d) => d.date_str));
    const lastPrevWeek = prevMonthSchedule.weeks[prevMonthSchedule.weeks.length - 1];

    const historicoMesAnteriorPorColaborador = employees.map((emp) => {
      let diasTrabalhados = 0;
      let diasAssistencia = 0;
      let diasFolga = 0;
      let diasFerias = 0;
      let ultimoDiaFolgaSemanaFinal: string | null = null;
      let ultimoDiaFolgaIndex: number | null = null;
      const folgasSemanasAnteriores: { semana: string; day_index: number; dia: string }[] = [];

      for (const w of prevMonthSchedule.weeks) {
        const weekOff = w.schedule.assignments.find(
          (a) => a.employee_id === emp.id && (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA')
        );
        if (weekOff) {
          folgasSemanasAnteriores.push({
            semana: w.week_start,
            day_index: weekOff.day_index,
            dia: DAY_SHORT[weekOff.day_index],
          });
        }
        for (const a of w.schedule.assignments) {
          if (a.employee_id !== emp.id || !prevMonthDateSet.has(a.date_str)) continue;
          if (a.status === 'TRABALHANDO') diasTrabalhados++;
          else if (a.status === 'ASSISTENCIA') {
            diasTrabalhados++;
            diasAssistencia++;
          } else if (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA') {
            diasFolga++;
          } else if (a.status === 'FERIAS') {
            diasFerias++;
          }
        }
      }

      if (lastPrevWeek) {
        const lastOff = lastPrevWeek.schedule.assignments.find(
          (a) => a.employee_id === emp.id && (a.status === 'FOLGA_CICLO' || a.status === 'FOLGA_TROCADA')
        );
        if (lastOff) {
          ultimoDiaFolgaIndex = lastOff.day_index;
          ultimoDiaFolgaSemanaFinal = DAY_SHORT[lastOff.day_index];
        } else {
          const cyc = getCyclicDayOff(emp.base_day_off_index, lastPrevWeek.schedule.week_offset);
          ultimoDiaFolgaIndex = cyc;
          ultimoDiaFolgaSemanaFinal = DAY_SHORT[cyc];
        }
      }

      const firstTargetWeek = targetMonthSchedule.weeks[0];
      const sameBorderWeek = lastPrevWeek && firstTargetWeek && lastPrevWeek.week_start === firstTargetWeek.week_start;
      const proximoDiaEsperadoInicioMes =
        ultimoDiaFolgaIndex !== null
          ? sameBorderWeek
            ? ultimoDiaFolgaIndex
            : (ultimoDiaFolgaIndex + 1) % 6
          : emp.base_day_off_index;

      return {
        employee_id: emp.id,
        nome: emp.name,
        setor_principal_id: emp.primary_sector_id,
        assina_pelo_setor: emp.can_sign,
        mes_anterior_resumo: {
          dias_trabalhados: diasTrabalhados,
          dias_em_assistencia_outro_setor: diasAssistencia,
          dias_folga: diasFolga,
          dias_ferias: diasFerias,
          sequencia_folgas_semanas_mes_anterior: folgasSemanasAnteriores,
          folga_na_ultima_semana_do_mes_anterior: ultimoDiaFolgaSemanaFinal,
          folga_esperada_1a_semana_deste_mes_pela_continuidade: DAY_SHORT[proximoDiaEsperadoInicioMes],
          folga_esperada_1a_semana_index: proximoDiaEsperadoInicioMes,
        },
      };
    });

    // Identify any deficit, missing-signer days, partial/full vacations, and holidays across the target month's weeks
    const targetMonthDateSet = new Set(targetMonthSchedule.days.map((d) => d.date_str));
    const semanasDoMesAlvo = targetMonthSchedule.weeks.map((w, idx) => {
      const deficits = w.schedule.sector_metrics
        .filter((m) => targetMonthDateSet.has(m.date_str) && !m.is_holiday && (m.status === 'CRITICO' || m.missing_signer))
        .map((m) => ({
          day_index: m.day_index,
          dia: DAY_SHORT[m.day_index],
          data: m.date_str,
          sector_id: m.sector_id,
          setor: m.sector_name,
          presentes: m.effective_present,
          minimo: m.min_required,
          falta_escrevente_que_assina: m.missing_signer,
        }));

      // Collect ALL vacation days across Mon..Sat (including partial-week vacations)
      const vacByEmp = new Map<number, { employee_id: number; nome: string; setor_id: number; dias_ferias: { day_index: number; dia: string; data: string }[] }>();
      for (const a of w.schedule.assignments) {
        if (a.status !== 'FERIAS') continue;
        if (!vacByEmp.has(a.employee_id)) {
          vacByEmp.set(a.employee_id, {
            employee_id: a.employee_id,
            nome: a.employee_name,
            setor_id: a.primary_sector_id,
            dias_ferias: [],
          });
        }
        vacByEmp.get(a.employee_id)!.dias_ferias.push({
          day_index: a.day_index,
          dia: DAY_SHORT[a.day_index],
          data: a.date_str,
        });
      }
      const feriasNaSemana = Array.from(vacByEmp.values());

      const feriadosNaSemana = w.schedule.days
        .filter((d) => d.is_holiday && targetMonthDateSet.has(d.date_str))
        .map((d) => ({ day_index: d.day_index, dia: DAY_SHORT[d.day_index], data: d.date_str, nome: d.holiday_name }));

      return {
        ordem_semana_no_mes: idx + 1,
        week_start: w.week_start,
        week_label: w.week_label,
        week_offset: w.schedule.week_offset,
        etapa_ciclo: w.cycle_step_label,
        feriados_fechados: feriadosNaSemana,
        colaboradores_em_ferias: feriasNaSemana,
        pontos_de_atencao_ou_deficit: deficits,
      };
    });

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const sectorByIdForMonthAi = new Map(sectors.map((s) => [s.id, s]));

    const promptContext = {
      mes_alvo: targetMonthSchedule.month_label,
      ano_alvo: targetYear,
      mes_numero: targetMonth,
      primeira_semana_mes_alvo: targetMonthSchedule.weeks[0]?.week_start || '',
      considerar_historico_mes_anterior: considerPrevMonth,
      mes_anterior_referencia: prevMonthSchedule.month_label,
      resumo_geral_mes_anterior: prevMonthSchedule.summary,
      objetivo_gestor: customGoal,
      setores: sectors.map((s) => ({
        id: s.id,
        nome: s.name,
        sigla: s.code,
        minimo_diario: s.min_daily_staff,
        ideal_diario: s.ideal_daily_staff,
        exige_escrevente_que_assina: s.requires_signer,
      })),
      colaboradores: employees.map((e) => ({
        id: e.id,
        nome: e.name,
        setor_principal_id: e.primary_sector_id,
        setor_principal_nome: sectorByIdForMonthAi.get(e.primary_sector_id)?.name || '',
        setores_assistencia_secundaria_ids: e.secondary_sector_ids,
        setores_assistencia_por_ordem_prioridade: e.secondary_sector_ids.map((sid, idx) => ({
          ordem_prioridade: idx + 1,
          label_prioridade: `${idx + 1}ª Ajuda`,
          sector_id: sid,
          setor_nome: sectorByIdForMonthAi.get(sid)?.name || '',
        })),
        assina_pelo_setor: e.can_sign,
        par_folga_conjunta_id: e.paired_employee_id,
        modo_par: e.pair_mode,
      })),
      historico_mes_anterior_por_colaborador: considerPrevMonth ? historicoMesAnteriorPorColaborador : [],
      semanas_do_mes_alvo: semanasDoMesAlvo,
    };

    const promptText = `Você é um Especialista em Gestão Operacional de Cartórios e Tabelionatos no Brasil (turno único, Segunda a Sábado).
Sua missão é montar e otimizar a ESCALA MENSAL COMPLETA do mês selecionado (${targetMonthSchedule.month_label}), analisando e dando continuidade justa à escala do MÊS ANTERIOR (${prevMonthSchedule.month_label}):

1. CONTINUIDADE DO MÊS ANTERIOR E DISTRIBUIÇÃO JUSTA DE SEGUNDA A SÁBADO ('folgas_primeira_semana_mes'):
   - Verifique em 'historico_mes_anterior_por_colaborador' a 'sequencia_folgas_semanas_mes_anterior', 'folga_na_ultima_semana_do_mes_anterior' e 'folga_esperada_1a_semana_index'.
   - Defina em 'folgas_primeira_semana_mes' o 'dia_folga_primeira_semana_mes' (0=Segunda, 1=Terça, 2=Quarta, 3=Quinta, 4=Sexta, 5=Sábado) para a 1ª semana de ${targetMonthSchedule.month_label} — o sistema avançará automaticamente +1 dia em cada semana seguinte do mês (Seg → Ter → Qua → Qui → Sex → Sáb → Seg).
   - Espalhe as folgas dos colegas do mesmo setor pelos 6 dias (Segunda a Sábado) para nunca desfalcar nenhum setor e dar continuidade justa sem repetir folgas consecutivas.
   - Priorize escalar para 'alocacoes_mensais_recomendadas' (status 'ASSISTENCIA') os colaboradores habilitados que tiveram MENOS assistências no mês anterior.

2. RESPEITO ABSOLUTO A FÉRIAS E FERIADOS:
   - Em 'semanas_do_mes_alvo', observe TODOS os dias listados em 'feriados_fechados' e TODOS os dias em 'colaboradores_em_ferias' ('dias_ferias', incluindo férias parciais no meio da semana).
   - NUNCA gere alocações de trabalho ou assistência em dias de feriado (serventia fechada) ou para colaboradores nos dias em que estiverem de férias. Quando alguém estiver de férias, reforce a cobertura do setor dela com quem estiver ativo.

3. ORDEM DE PRIORIDADE NA AJUDA INTERSETORIAL:
   - Cada colaborador possui 'setores_assistencia_por_ordem_prioridade' (1ª Ajuda, 2ª Ajuda, 3ª Ajuda...).
   - Sempre que precisar alocar um colaborador em assistência para cobrir outro setor, respeite a ordem de prioridade cadastrada (escale primeiro quem tem aquele setor como 1ª Ajuda antes de 2ª ou 3ª Ajuda) e cite a prioridade na justificativa.

4. REGRA OBRIGATÓRIA DE ASSINATURA (PRIORIDADE MÁXIMA):
   - Todo setor com 'exige_escrevente_que_assina: true' DEVE ter pelo menos 1 colaborador com 'assina_pelo_setor: true' trabalhando em TODOS os dias abertos de todas as semanas de ${targetMonthSchedule.month_label}.

5. DUPLAS DE FOLGA CONJUNTA:
   - Mantenha colaboradores com 'par_folga_conjunta_id' com o mesmo 'dia_folga_primeira_semana_mes' sempre que isso não deixe um setor sem escrevente que assina.

6. Forneça um diagnóstico mensal detalhando como o histórico de ${prevMonthSchedule.month_label}, a rotação de folgas Segunda–Sábado, as férias, os feriados e a ordem de prioridade de ajuda foram respeitados.

Dados Operacionais:
${JSON.stringify(promptContext, null, 2)}`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        resumo_executivo: {
          type: Type.STRING,
          description: 'Resumo executivo da montagem da escala mensal completa e cobertura dos setores.',
        },
        analise_continuidade_mes_anterior: {
          type: Type.STRING,
          description: 'Explicação clara de como a escala e o histórico do mês anterior foram considerados para distribuir as folgas de Segunda a Sábado neste mês.',
        },
        nivel_risco_mensal: {
          type: Type.STRING,
          description: 'BAIXO, MODERADO ou ALTO',
        },
        folgas_primeira_semana_mes: {
          type: Type.ARRAY,
          description: 'Dia de folga (0=Segunda a 5=Sábado) na 1ª semana do mês alvo para cada colaborador (as semanas seguintes do mês avançam +1 dia automaticamente).',
          items: {
            type: Type.OBJECT,
            properties: {
              employee_id: { type: Type.INTEGER },
              dia_folga_primeira_semana_mes: {
                type: Type.INTEGER,
                description: '0=Segunda, 1=Terça, 2=Quarta, 3=Quinta, 4=Sexta, 5=Sábado',
              },
            },
            required: ['employee_id', 'dia_folga_primeira_semana_mes'],
          },
        },
        alocacoes_mensais_recomendadas: {
          type: Type.ARRAY,
          description: 'Alocações de assistência intersetorial recomendadas para as semanas do mês selecionado (nunca em feriados ou férias).',
          items: {
            type: Type.OBJECT,
            properties: {
              week_start: {
                type: Type.STRING,
                description: 'Data da segunda-feira da semana (AAAA-MM-DD) conforme listado em semanas_do_mes_alvo',
              },
              day_index: {
                type: Type.INTEGER,
                description: '0=Segunda a 5=Sábado',
              },
              employee_id: { type: Type.INTEGER },
              assigned_sector_id: { type: Type.INTEGER },
              status: {
                type: Type.STRING,
                description: 'ASSISTENCIA ou TRABALHANDO',
              },
              justificativa: { type: Type.STRING },
            },
            required: ['week_start', 'day_index', 'employee_id', 'assigned_sector_id', 'status', 'justificativa'],
          },
        },
        analise_duplas_e_ferias: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        dicas_operacionais: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: [
        'resumo_executivo',
        'analise_continuidade_mes_anterior',
        'nivel_risco_mensal',
        'folgas_primeira_semana_mes',
        'alocacoes_mensais_recomendadas',
        'analise_duplas_e_ferias',
        'dicas_operacionais',
      ],
    };

    const candidateModels: { model: string; useLowThinking: boolean }[] = [
      { model: 'gemini-4-hydrogen', useLowThinking: true },
      { model: 'gemini-4-hydrogen', useLowThinking: true },
      { model: 'gemini-3.1-flash-lite', useLowThinking: false },
      { model: 'gemini-4-hydrogen', useLowThinking: true },
    ];

    let responseText = '';
    let lastError: any = null;

    for (let attempt = 0; attempt < candidateModels.length; attempt++) {
      const { model, useLowThinking } = candidateModels[attempt];
      try {
        const response = await ai.models.generateContent({
          model,
          contents: promptText,
          config: {
            ...(useLowThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            responseMimeType: 'application/json',
            responseSchema,
          },
        });
        responseText = (response.text ?? '').trim();
        if (responseText) break;
      } catch (err: any) {
        lastError = err;
        const rawMsg = String(err?.message || err || '');
        const status = Number(err?.status || err?.code || 0);
        const isTransient =
          status === 503 ||
          status === 429 ||
          status === 500 ||
          rawMsg.includes('503') ||
          rawMsg.includes('UNAVAILABLE') ||
          rawMsg.includes('high demand') ||
          rawMsg.includes('overloaded') ||
          rawMsg.includes('RESOURCE_EXHAUSTED');

        if (!isTransient || attempt === candidateModels.length - 1) {
          throw err;
        }
        const backoffMs = 1200 * Math.pow(1.8, attempt);
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }

    if (!responseText && lastError) {
      throw lastError;
    }

    const parsed = JSON.parse(responseText || '{}');

    // Apply changes to SQLite inside an atomic transaction across the target month's weeks
    const validEmpIds = new Set(employees.map((e) => e.id));
    const validSecIds = new Set(sectors.map((s) => s.id));
    const validWeekStarts = new Set(targetMonthSchedule.weeks.map((w) => w.week_start));
    const firstWeekOffset = targetMonthSchedule.weeks[0]?.schedule.week_offset ?? 0;

    const applyMonthTx = db.transaction(() => {
      const folgasMonthList = Array.isArray(parsed.folgas_primeira_semana_mes)
        ? parsed.folgas_primeira_semana_mes
        : [];
      if (folgasMonthList.length > 0) {
        const updateBaseDay = db.prepare('UPDATE employees SET base_day_off_index = ? WHERE id = ?');
        for (const item of folgasMonthList) {
          const empId = Number(item.employee_id);
          const firstWkDayOff = Number(item.dia_folga_primeira_semana_mes);
          if (validEmpIds.has(empId) && Number.isInteger(firstWkDayOff) && firstWkDayOff >= 0 && firstWkDayOff <= 5) {
            const calibratedBase = (((firstWkDayOff - firstWeekOffset) % 6) + 6) % 6;
            updateBaseDay.run(calibratedBase, empId);
          }
        }
      }

      // Mark all Mon..Sat days of this target month as explicitly scheduled by Monthly AI
      markMonthAsScheduled(targetYear, targetMonth, 'IA_MENSAL');

      // Clear previous overrides on dates belonging to this target month so the new monthly AI plan applies cleanly
      const delOverrideOnDay = db.prepare('DELETE FROM schedule_overrides WHERE week_start = ? AND day_index = ?');
      for (const d of targetMonthSchedule.days) {
        delOverrideOnDay.run(d.week_start, d.day_index);
      }

      if (Array.isArray(parsed.alocacoes_mensais_recomendadas)) {
        const refreshedEmployees = getAllEmployees().filter((e) => e.active);
        const upsert = db.prepare(`
          INSERT INTO schedule_overrides (week_start, day_index, employee_id, status, assigned_sector_id, is_assistance, note)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(week_start, day_index, employee_id)
          DO UPDATE SET status = excluded.status, assigned_sector_id = excluded.assigned_sector_id,
                        is_assistance = excluded.is_assistance, note = excluded.note
        `);

        // Cache fresh week schedules without auto-assistance to verify holidays/vacations/cyclic day off
        const rawWeekSchedCache = new Map<string, ReturnType<typeof computeWeekSchedule>>();
        for (const wk of validWeekStarts) {
          rawWeekSchedCache.set(wk, computeWeekSchedule(wk, false, true));
        }

        for (const rec of parsed.alocacoes_mensais_recomendadas) {
          const wkStart = getMondayOfDate(typeof rec.week_start === 'string' ? rec.week_start : undefined);
          const dayIdx = Number(rec.day_index);
          const empId = Number(rec.employee_id);
          const secId = Number(rec.assigned_sector_id);
          if (!validWeekStarts.has(wkStart)) continue;
          if (!Number.isInteger(dayIdx) || dayIdx < 0 || dayIdx > 5) continue;
          if (!validEmpIds.has(empId) || !validSecIds.has(secId)) continue;

          const dateOfCell = addDays(wkStart, dayIdx);
          if (!targetMonthDateSet.has(dateOfCell)) continue;

          const emp = refreshedEmployees.find((e) => e.id === empId);
          const rawSched = rawWeekSchedCache.get(wkStart);
          const currentAssign = rawSched?.assignments.find(
            (a) => a.employee_id === empId && a.day_index === dayIdx
          );
          if (
            !emp ||
            !currentAssign ||
            currentAssign.status === 'FERIADO' ||
            currentAssign.status === 'FERIAS' ||
            currentAssign.status === 'FOLGA_CICLO'
          ) {
            continue;
          }

          const isAssist = secId !== emp.primary_sector_id || rec.status === 'ASSISTENCIA' ? 1 : 0;
          const finalStatus = isAssist ? 'ASSISTENCIA' : 'TRABALHANDO';
          upsert.run(
            wkStart,
            dayIdx,
            empId,
            finalStatus,
            secId,
            isAssist,
            `[IA Mensal] ${String(rec.justificativa || 'Continuidade mensal').slice(0, 260)}`
          );
        }
      }
    });

    applyMonthTx();

    const updatedMonthSchedule = computeMonthSchedule(targetYear, targetMonth);

    res.json({
      ai_result: {
        ...parsed,
        mes_alvo_label: targetMonthSchedule.month_label,
        mes_anterior_label: prevMonthSchedule.month_label,
      },
      previous_month_summary: {
        month_label: prevMonthSchedule.month_label,
        summary: prevMonthSchedule.summary,
        employees_history: historicoMesAnteriorPorColaborador,
      },
      employees: getAllEmployees(),
      month_schedule: updatedMonthSchedule,
    });
  } catch (error: any) {
    console.error('Gemini AI Monthly Optimization Error:', error);
    const rawMsg = String(error?.message || error || '');
    if (rawMsg.includes('503') || rawMsg.includes('UNAVAILABLE') || rawMsg.includes('high demand')) {
      res.status(503).json({
        error: 'O serviço de IA está com alta demanda momentânea mesmo após novas tentativas automáticas. Aguarde alguns segundos e clique novamente em "Montar Escala do Mês com IA".',
      });
      return;
    }
    if (rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({
        error: 'Limite de requisições da IA atingido no momento. Aguarde cerca de 30 segundos ou verifique sua chave em Settings > Secrets.',
      });
      return;
    }
    res.status(500).json({
      error: error.message || 'Falha ao consultar a IA para montagem da escala mensal.',
    });
  }
});

// 11. Database Backup Export & Validated Atomic Restore (Admin Only)
const ALLOWED_BACKUP_SETTINGS = new Set([
  'cartorio_name',
  'anchor_monday',
  'cycle_offset_adjust',
  'db_preset_version',
  'holidays_seeded_v1',
]);

app.get('/api/admin/backup', verifyAdminPassword, (_req: Request, res: Response) => {
  try {
    const readSnapshot = db.transaction(() => {
      const rawSettings = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
      const settings = rawSettings.filter((s) => ALLOWED_BACKUP_SETTINGS.has(s.key));
      const sectors = db.prepare('SELECT * FROM sectors ORDER BY id ASC').all();
      const employees = db.prepare('SELECT * FROM employees ORDER BY id ASC').all();
      const vacations = db.prepare('SELECT * FROM vacations ORDER BY id ASC').all();
      const holidays = db.prepare('SELECT * FROM holidays ORDER BY date_str ASC').all();
      const schedule_overrides = db.prepare('SELECT * FROM schedule_overrides ORDER BY id ASC').all();
      const scheduled_days = db.prepare('SELECT * FROM scheduled_days ORDER BY date_str ASC').all();
      const swap_logs = db.prepare('SELECT * FROM swap_logs ORDER BY id ASC').all();
      return { settings, sectors, employees, vacations, holidays, schedule_overrides, scheduled_days, swap_logs };
    });

    const data = readSnapshot();
    const exportedAt = new Date().toISOString();
    const backupPayload = {
      app: 'EscalaTabelionato',
      schema_version: 4,
      exported_at: exportedAt,
      counts: {
        sectors: data.sectors.length,
        employees: data.employees.length,
        vacations: data.vacations.length,
        holidays: data.holidays.length,
        schedule_overrides: data.schedule_overrides.length,
        scheduled_days: data.scheduled_days.length,
        swap_logs: data.swap_logs.length,
      },
      data,
    };

    const dateTag = exportedAt.slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="backup_escala_cartorio_${dateTag}.json"`);
    res.json(backupPayload);
  } catch (error: any) {
    console.error('Database Backup Export Error:', error);
    res.status(500).json({ error: 'Falha ao gerar backup do banco de dados.' });
  }
});

app.post('/api/admin/restore', verifyAdminPassword, (req: Request, res: Response) => {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || body.app !== 'EscalaTabelionato' || !body.data || typeof body.data !== 'object') {
      res.status(400).json({ error: 'Arquivo de backup inválido. Selecione um arquivo .json exportado pelo EscalaTabelionato.' });
      return;
    }

    const { settings = [], sectors, employees = [], vacations = [], holidays, schedule_overrides = [], scheduled_days, swap_logs = [] } = body.data;

    if (
      !Array.isArray(sectors) ||
      !Array.isArray(employees) ||
      !Array.isArray(vacations) ||
      (holidays !== undefined && !Array.isArray(holidays)) ||
      !Array.isArray(schedule_overrides) ||
      !Array.isArray(swap_logs) ||
      !Array.isArray(settings)
    ) {
      res.status(400).json({ error: 'Estrutura do backup corrompida ou incompleta.' });
      return;
    }

    if (sectors.length === 0) {
      res.status(400).json({ error: 'O backup precisa conter pelo menos 1 setor cadastrado.' });
      return;
    }

    if (
      sectors.length > 200 ||
      employees.length > 2000 ||
      vacations.length > 5000 ||
      schedule_overrides.length > 20000 ||
      swap_logs.length > 10000
    ) {
      res.status(400).json({ error: 'O arquivo de backup excede os limites permitidos de registros.' });
      return;
    }

    // Validate & sanitize sectors
    const sectorIds = new Set<number>();
    const cleanSectors = sectors.map((s: any, idx: number) => {
      const id = Number(s?.id);
      if (!Number.isInteger(id) || id <= 0 || sectorIds.has(id)) {
        throw new Error(`Setor #${idx + 1} possui ID inválido ou duplicado.`);
      }
      const name = typeof s?.name === 'string' ? s.name.trim().slice(0, 120) : '';
      const code = typeof s?.code === 'string' ? s.code.trim().toUpperCase().slice(0, 4) : '';
      if (!name || !code) {
        throw new Error(`Setor ID ${id} precisa ter nome e sigla válidos.`);
      }
      sectorIds.add(id);
      return {
        id,
        name,
        code,
        color_hex: typeof s.color_hex === 'string' && /^#[0-9A-Fa-f]{6}$/.test(s.color_hex) ? s.color_hex : '#2563EB',
        color_bg: typeof s.color_bg === 'string' ? s.color_bg.slice(0, 40) : 'bg-blue-50',
        color_text: typeof s.color_text === 'string' ? s.color_text.slice(0, 40) : 'text-blue-800',
        color_border: typeof s.color_border === 'string' ? s.color_border.slice(0, 40) : 'border-blue-300',
        min_daily_staff: Math.max(1, Math.min(100, Number(s.min_daily_staff) || 1)),
        ideal_daily_staff: Math.max(1, Math.min(100, Number(s.ideal_daily_staff) || 2)),
        requires_signer: s.requires_signer === 0 || s.requires_signer === false ? 0 : 1,
        description: typeof s.description === 'string' ? s.description.slice(0, 400) : '',
      };
    });

    // Validate & sanitize employees
    const employeeIds = new Set<number>();
    const cleanEmployees = employees.map((e: any, idx: number) => {
      const id = Number(e?.id);
      if (!Number.isInteger(id) || id <= 0 || employeeIds.has(id)) {
        throw new Error(`Colaborador #${idx + 1} possui ID inválido ou duplicado.`);
      }
      const name = typeof e?.name === 'string' ? e.name.trim().slice(0, 150) : '';
      const priSecId = Number(e?.primary_sector_id);
      if (!name || !sectorIds.has(priSecId)) {
        throw new Error(`Colaborador ID ${id} possui nome ou setor principal inválido.`);
      }
      let secIds: number[] = [];
      if (Array.isArray(e.secondary_sector_ids)) {
        secIds = e.secondary_sector_ids.map(Number).filter((sid: number) => sectorIds.has(sid) && sid !== priSecId);
      } else if (typeof e.secondary_sector_ids === 'string') {
        try {
          const parsedArr = JSON.parse(e.secondary_sector_ids);
          if (Array.isArray(parsedArr)) {
            secIds = parsedArr.map(Number).filter((sid: number) => sectorIds.has(sid) && sid !== priSecId);
          }
        } catch {
          secIds = [];
        }
      }
      const baseDay = Number(e.base_day_off_index);
      const safeBaseDay = Number.isInteger(baseDay) && baseDay >= 0 && baseDay <= 5 ? baseDay : 0;
      const pairMode = e.pair_mode === 'ESTRITO' ? 'ESTRITO' : 'PREFERENCIAL';
      employeeIds.add(id);
      return {
        id,
        name,
        role: typeof e.role === 'string' ? e.role.trim().slice(0, 100) : 'Escrevente',
        primary_sector_id: priSecId,
        secondary_sector_ids: JSON.stringify(Array.from(new Set(secIds))),
        base_day_off_index: safeBaseDay,
        day_off_auto: e.day_off_auto === 0 || e.day_off_auto === false ? 0 : 1,
        can_sign: e.can_sign === 1 || e.can_sign === true ? 1 : 0,
        paired_employee_id: e.paired_employee_id ? Number(e.paired_employee_id) : null,
        pair_reason: typeof e.pair_reason === 'string' ? e.pair_reason.slice(0, 200) : '',
        pair_mode: pairMode,
        shift_type: 'Turno Único',
        active: e.active === 0 || e.active === false ? 0 : 1,
        notes: typeof e.notes === 'string' ? e.notes.slice(0, 500) : '',
      };
    });

    // Ensure paired_employee_id points to a valid restored employee (or null)
    for (const emp of cleanEmployees) {
      if (emp.paired_employee_id !== null && (!employeeIds.has(emp.paired_employee_id) || emp.paired_employee_id === emp.id)) {
        emp.paired_employee_id = null;
      }
    }

    // Validate & sanitize vacations
    const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
    const cleanVacations = vacations
      .filter((v: any) => employeeIds.has(Number(v?.employee_id)) && isoDateRegex.test(String(v?.start_date || '')) && isoDateRegex.test(String(v?.end_date || '')))
      .map((v: any) => {
        const subId = v.substitute_employee_id ? Number(v.substitute_employee_id) : null;
        return {
          employee_id: Number(v.employee_id),
          start_date: String(v.start_date),
          end_date: String(v.end_date),
          type: typeof v.type === 'string' ? v.type.slice(0, 50) : 'FERIAS_REGULAMENTARES',
          status: typeof v.status === 'string' ? v.status.slice(0, 30) : 'PLANEJADA',
          substitute_employee_id: subId && employeeIds.has(subId) ? subId : null,
          notes: typeof v.notes === 'string' ? v.notes.slice(0, 500) : '',
        };
      });

    // Validate & sanitize schedule overrides
    const cleanOverrides = schedule_overrides
      .filter(
        (o: any) =>
          isoDateRegex.test(String(o?.week_start || '')) &&
          Number.isInteger(Number(o?.day_index)) &&
          Number(o.day_index) >= 0 &&
          Number(o.day_index) <= 5 &&
          employeeIds.has(Number(o?.employee_id)) &&
          sectorIds.has(Number(o?.assigned_sector_id))
      )
      .map((o: any) => ({
        week_start: String(o.week_start),
        day_index: Number(o.day_index),
        employee_id: Number(o.employee_id),
        status: typeof o.status === 'string' ? o.status.slice(0, 30) : 'TRABALHANDO',
        assigned_sector_id: Number(o.assigned_sector_id),
        is_assistance: o.is_assistance === 1 || o.is_assistance === true ? 1 : 0,
        note: typeof o.note === 'string' ? o.note.slice(0, 500) : '',
      }));

    // Validate & sanitize swap logs
    const cleanSwapLogs = swap_logs
      .filter((l: any) => employeeIds.has(Number(l?.requester_id)) && employeeIds.has(Number(l?.target_id)))
      .map((l: any) => ({
        week_start: isoDateRegex.test(String(l.week_start || '')) ? String(l.week_start) : getMondayOfDate(),
        requester_id: Number(l.requester_id),
        target_id: Number(l.target_id),
        requester_old_day: Math.max(0, Math.min(5, Number(l.requester_old_day) || 0)),
        target_old_day: Math.max(0, Math.min(5, Number(l.target_old_day) || 0)),
        reason: typeof l.reason === 'string' ? l.reason.slice(0, 300) : '',
        impact_analysis: typeof l.impact_analysis === 'string' ? l.impact_analysis.slice(0, 300) : '',
        created_at: typeof l.created_at === 'string' ? l.created_at.slice(0, 40) : new Date().toISOString().slice(0, 19).replace('T', ' '),
      }));

    // Validate & sanitize holidays if present in backup
    const hasHolidaysInBackup = Array.isArray(holidays);
    const cleanHolidays = hasHolidaysInBackup
      ? holidays
          .slice(0, 2000)
          .filter((h: any) => isoDateRegex.test(String(h?.date_str || '')) && typeof h?.name === 'string' && h.name.trim())
          .map((h: any) => ({
            date_str: String(h.date_str),
            name: h.name.trim().slice(0, 140),
            type: typeof h.type === 'string' && ALLOWED_HOLIDAY_TYPES.has(h.type) ? h.type : 'FERIADO_MUNICIPAL',
            notes: typeof h.notes === 'string' ? h.notes.slice(0, 300) : '',
          }))
      : [];

    // Validate & sanitize scheduled_days if present in backup
    const hasScheduledDaysInBackup = Array.isArray(scheduled_days);
    const cleanScheduledDays = hasScheduledDaysInBackup
      ? scheduled_days
          .slice(0, 5000)
          .filter((sd: any) => isoDateRegex.test(String(sd?.date_str || '')))
          .map((sd: any) => ({
            date_str: String(sd.date_str),
            source: typeof sd.source === 'string' ? sd.source.slice(0, 30) : 'RESTORE',
          }))
      : [];

    // Sanitize allowlisted operational settings (never overwrites admin_password)
    const cleanSettings = settings
      .filter((s: any) => typeof s?.key === 'string' && ALLOWED_BACKUP_SETTINGS.has(s.key) && typeof s?.value === 'string')
      .map((s: any) => ({ key: s.key, value: s.value.slice(0, 200) }));

    // Execute atomic restore transaction
    const restoreTx = db.transaction(() => {
      db.prepare('DELETE FROM swap_logs').run();
      db.prepare('DELETE FROM schedule_overrides').run();
      db.prepare('DELETE FROM scheduled_days').run();
      db.prepare('DELETE FROM vacations').run();
      db.prepare('DELETE FROM employees').run();
      db.prepare('DELETE FROM sectors').run();
      if (hasHolidaysInBackup) {
        db.prepare('DELETE FROM holidays').run();
      }

      const insSector = db.prepare(`
        INSERT INTO sectors (id, name, code, color_hex, color_bg, color_text, color_border, min_daily_staff, ideal_daily_staff, requires_signer, description)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const s of cleanSectors) {
        insSector.run(
          s.id,
          s.name,
          s.code,
          s.color_hex,
          s.color_bg,
          s.color_text,
          s.color_border,
          s.min_daily_staff,
          s.ideal_daily_staff,
          s.requires_signer,
          s.description
        );
      }

      const insEmp = db.prepare(`
        INSERT INTO employees (
          id, name, role, primary_sector_id, secondary_sector_ids, base_day_off_index,
          day_off_auto, can_sign, paired_employee_id, pair_reason, pair_mode, shift_type, active, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const e of cleanEmployees) {
        insEmp.run(
          e.id,
          e.name,
          e.role,
          e.primary_sector_id,
          e.secondary_sector_ids,
          e.base_day_off_index,
          e.day_off_auto,
          e.can_sign,
          e.paired_employee_id,
          e.pair_reason,
          e.pair_mode,
          e.shift_type,
          e.active,
          e.notes
        );
      }

      const insVac = db.prepare(`
        INSERT INTO vacations (employee_id, start_date, end_date, type, status, substitute_employee_id, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const v of cleanVacations) {
        insVac.run(v.employee_id, v.start_date, v.end_date, v.type, v.status, v.substitute_employee_id, v.notes);
      }

      if (hasHolidaysInBackup) {
        const insHol = db.prepare(`
          INSERT OR REPLACE INTO holidays (date_str, name, type, notes)
          VALUES (?, ?, ?, ?)
        `);
        for (const h of cleanHolidays) {
          insHol.run(h.date_str, h.name, h.type, h.notes);
        }
      }

      const insOverride = db.prepare(`
        INSERT OR REPLACE INTO schedule_overrides (week_start, day_index, employee_id, status, assigned_sector_id, is_assistance, note)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const o of cleanOverrides) {
        insOverride.run(o.week_start, o.day_index, o.employee_id, o.status, o.assigned_sector_id, o.is_assistance, o.note);
      }

      const insScheduledDay = db.prepare(`
        INSERT OR REPLACE INTO scheduled_days (date_str, source)
        VALUES (?, ?)
      `);
      if (hasScheduledDaysInBackup) {
        for (const sd of cleanScheduledDays) {
          insScheduledDay.run(sd.date_str, sd.source);
        }
      } else {
        // Legacy backup fallback: mark weeks that had overrides as scheduled
        const legacyWeeks = new Set(cleanOverrides.map((o) => o.week_start));
        for (const wk of legacyWeeks) {
          for (let d = 0; d < 6; d++) {
            insScheduledDay.run(addDays(wk, d), 'RESTORE');
          }
        }
      }

      const insSwap = db.prepare(`
        INSERT INTO swap_logs (week_start, requester_id, target_id, requester_old_day, target_old_day, reason, impact_analysis, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const l of cleanSwapLogs) {
        insSwap.run(l.week_start, l.requester_id, l.target_id, l.requester_old_day, l.target_old_day, l.reason, l.impact_analysis, l.created_at);
      }

      const upsertSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
      for (const st of cleanSettings) {
        upsertSetting.run(st.key, st.value);
      }
      upsertSetting.run('db_preset_version', 'v2_user_requested_sectors');
    });

    restoreTx();

    res.json({
      success: true,
      restored_counts: {
        sectors: cleanSectors.length,
        employees: cleanEmployees.length,
        vacations: cleanVacations.length,
        holidays: hasHolidaysInBackup ? cleanHolidays.length : (db.prepare('SELECT COUNT(*) as c FROM holidays').get() as { c: number }).c,
        schedule_overrides: cleanOverrides.length,
        swap_logs: cleanSwapLogs.length,
      },
    });
  } catch (error: any) {
    console.error('Database Restore Error:', error);
    res.status(400).json({ error: error.message || 'Não foi possível restaurar o arquivo de backup.' });
  }
});

// Ensure unknown /api/* routes always return JSON (never index.html)
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Rota da API não encontrada.' });
});

// Vite middleware in development, or static serving in production
async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const distPath = path.resolve(serverDir, 'dist');
  const distIndexPath = path.join(distPath, 'index.html');
  const isProd = isProdRuntime;

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    if (!fs.existsSync(distIndexPath)) {
      console.warn(`Aviso: ${distIndexPath} não encontrado. Execute "npm run build" antes de iniciar em produção.`);
    }
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(distIndexPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EscalaTabelionato Server running on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
  });
}

startServer();
