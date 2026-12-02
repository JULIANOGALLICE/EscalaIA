export type DayIndex = 0 | 1 | 2 | 3 | 4 | 5; // 0=Segunda, 1=Terça, 2=Quarta, 3=Quinta, 4=Sexta, 5=Sábado

export const DAY_NAMES: Record<DayIndex, string> = {
  0: 'Segunda-feira',
  1: 'Terça-feira',
  2: 'Quarta-feira',
  3: 'Quinta-feira',
  4: 'Sexta-feira',
  5: 'Sábado',
};

export const DAY_SHORT_NAMES: Record<DayIndex, string> = {
  0: 'Segunda',
  1: 'Terça',
  2: 'Quarta',
  3: 'Quinta',
  4: 'Sexta',
  5: 'Sábado',
};

export interface Sector {
  id: number;
  name: string;
  code: string;
  color_hex: string;
  color_bg: string;
  color_text: string;
  color_border: string;
  min_daily_staff: number;
  ideal_daily_staff: number;
  requires_signer: boolean;
  description: string;
}

export interface Employee {
  id: number;
  name: string;
  role: string;
  primary_sector_id: number;
  secondary_sector_ids: number[];
  base_day_off_index: DayIndex;
  day_off_auto: boolean;
  can_sign: boolean;
  paired_employee_id: number | null;
  pair_reason: string;
  pair_mode: 'PREFERENCIAL' | 'ESTRITO';
  active: boolean;
  notes: string;
}

export interface Vacation {
  id: number;
  employee_id: number;
  employee_name?: string;
  sector_name?: string;
  start_date: string;
  end_date: string;
  type: 'FERIAS_REGULAMENTARES' | 'LICENCA_MEDICA' | 'ABONO_COMPENSATORIO';
  status: 'APROVADA' | 'PLANEJADA' | 'EM_ANDAMENTO';
  substitute_employee_id: number | null;
  substitute_name?: string;
  notes: string;
}

export interface Holiday {
  id: number;
  date_str: string;
  name: string;
  type: 'FERIADO_NACIONAL' | 'FERIADO_MUNICIPAL' | 'RECESSO_FORENSE' | 'PONTO_FACULTATIVO';
  notes: string;
}

export type ShiftStatus = 'TRABALHANDO' | 'ASSISTENCIA' | 'FOLGA_CICLO' | 'FOLGA_TROCADA' | 'FERIAS' | 'FERIADO' | 'SEM_ESCALA';

export interface DailyAssignment {
  day_index: DayIndex;
  date_str: string;
  employee_id: number;
  employee_name: string;
  employee_role: string;
  can_sign: boolean;
  primary_sector_id: number;
  assigned_sector_id: number;
  status: ShiftStatus;
  is_assistance: boolean;
  cyclic_day_off: DayIndex;
  paired_employee_id: number | null;
  paired_together_today: boolean;
  note: string;
  is_override: boolean;
}

export interface SectorDailyMetric {
  sector_id: number;
  sector_name: string;
  day_index: DayIndex;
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
}

export interface SwapCandidate {
  target_employee_id: number;
  target_employee_name: string;
  target_sector_id: number;
  target_sector_name: string;
  target_current_day_off: DayIndex;
  requester_current_day_off: DayIndex;
  compatibility_score: number;
  reason: string;
  impact_level: 'ZERO_IMPACTO' | 'BAIXO_IMPACTO' | 'REQUER_ASSISTENCIA';
}

export interface SwapLog {
  id: number;
  week_start: string;
  requester_id: number;
  requester_name: string;
  target_id: number;
  target_name: string;
  requester_old_day: DayIndex;
  target_old_day: DayIndex;
  reason: string;
  impact_analysis: string;
  created_at: string;
}

export interface WeekScheduleResponse {
  week_start: string;
  week_end: string;
  week_offset: number;
  cycle_step_label: string;
  is_scheduled: boolean;
  scheduled_days_count: number;
  open_days_count: number;
  days: {
    day_index: DayIndex;
    date_str: string;
    label: string;
    short_date: string;
    is_holiday: boolean;
    holiday_name: string | null;
    holiday_type: string | null;
    is_scheduled: boolean;
  }[];
  assignments: DailyAssignment[];
  sector_metrics: SectorDailyMetric[];
  summary: {
    total_active_employees: number;
    total_assistances_allocated: number;
    total_critical_slots: number;
    total_missing_signer_slots: number;
    total_warning_slots: number;
    total_holidays_in_week: number;
    paired_couples_total: number;
    paired_couples_matched: number;
    employees_on_vacation: number;
    overall_health_pct: number;
  };
  next_6_weeks_cycle: {
    week_offset: number;
    week_start: string;
    week_label: string;
    employee_days_off: Record<number, DayIndex>;
  }[];
}

export interface MonthDayColumn {
  date_str: string;
  day_of_month: number;
  day_index: DayIndex;
  week_start: string;
  short_weekday: string;
  is_holiday: boolean;
  holiday_name: string | null;
  is_scheduled: boolean;
}

export interface MonthWeekEntry {
  week_start: string;
  week_end: string;
  week_label: string;
  cycle_step_label: string;
  schedule: WeekScheduleResponse;
}

export interface MonthScheduleResponse {
  year: number;
  month: number; // 1..12
  month_label: string;
  month_start: string;
  month_end: string;
  days: MonthDayColumn[];
  weeks: MonthWeekEntry[];
  summary: {
    total_workdays: number;
    open_workdays: number;
    scheduled_days: number;
    is_scheduled: boolean;
    total_holidays: number;
    total_assistances: number;
    total_critical_slots: number;
    total_missing_signer_slots: number;
    total_overrides: number;
    overall_health_pct: number;
  };
}

