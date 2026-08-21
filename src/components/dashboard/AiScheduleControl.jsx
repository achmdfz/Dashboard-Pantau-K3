import { useState } from 'react';
import { Power, Clock, Calendar, Check, RefreshCw, Save, Cpu } from 'lucide-react';
import { toggleCameraAiStatus, updateCameraSchedule } from '../../services/api';

const ALL_DAYS = [
  { id: 'mon', label: 'Sen' },
  { id: 'tue', label: 'Sel' },
  { id: 'wed', label: 'Rab' },
  { id: 'thu', label: 'Kam' },
  { id: 'fri', label: 'Jum' },
  { id: 'sat', label: 'Sab' },
  { id: 'sun', label: 'Min' },
];

export default function AiScheduleControl({ camera, onUpdated }) {
  // AI Inference Toggle state
  const [isAiActive, setIsAiActive] = useState(camera.is_ai_active ?? camera.is_active ?? true);
  const [toggling, setToggling] = useState(false);

  // Schedule state
  const initialSchedule = camera.schedule || {
    enabled: false,
    start_time: '08:00',
    end_time: '17:00',
    days: ['mon', 'tue', 'wed', 'thu', 'fri'],
  };

  const [scheduleMode, setScheduleMode] = useState(initialSchedule.enabled ? 'scheduled' : '24_7');
  const [startTime, setStartTime] = useState(initialSchedule.start_time || '08:00');
  const [endTime, setEndTime] = useState(initialSchedule.end_time || '17:00');
  const [selectedDays, setSelectedDays] = useState(new Set(initialSchedule.days || ['mon', 'tue', 'wed', 'thu', 'fri']));
  
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleSaved, setScheduleSaved] = useState(false);

  // Handle AI ON/OFF Toggle
  const handleToggleAi = async () => {
    const nextState = !isAiActive;
    setToggling(true);
    const result = await toggleCameraAiStatus(camera.id, nextState);
    setToggling(false);
    if (result) {
      setIsAiActive(nextState);
      onUpdated?.({ is_ai_active: nextState, is_active: nextState });
    }
  };

  // Toggle Day selection
  const toggleDay = (dayId) => {
    setSelectedDays(prev => {
      const next = new Set(prev);
      if (next.has(dayId)) next.delete(dayId); else next.add(dayId);
      return next;
    });
    setScheduleSaved(false);
  };

  // Handle Save Schedule
  const handleSaveSchedule = async () => {
    setSavingSchedule(true);
    const payload = {
      enabled: scheduleMode === 'scheduled',
      start_time: startTime,
      end_time: endTime,
      days: Array.from(selectedDays),
    };
    const result = await updateCameraSchedule(camera.id, payload);
    setSavingSchedule(false);
    if (result) {
      setScheduleSaved(true);
      onUpdated?.({ schedule: payload });
      setTimeout(() => setScheduleSaved(false), 2000);
    }
  };

  return (
    <div className="space-y-3">
      {/* ── AI Power Toggle ── */}
      <div className={`p-3 rounded-lg border transition-all duration-300
                       ${isAiActive
                         ? 'bg-emerald-500/8 border-emerald-500/25'
                         : 'bg-rose-500/8 border-rose-500/25'}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors
                             ${isAiActive ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}`}>
              <Power className="w-3.5 h-3.5" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold dark:text-slate-100 text-slate-800">AI Monitoring</span>
                <span className={`px-1.5 py-px rounded text-[8px] font-extrabold uppercase tracking-wider
                                 ${isAiActive ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}`}>
                  {isAiActive ? 'ON' : 'OFF'}
                </span>
              </div>
              <p className="text-[9px] text-slate-500 flex items-center gap-1">
                <Cpu className="w-2.5 h-2.5" />
                {isAiActive ? 'YOLO aktif' : 'Dijeda'}
              </p>
            </div>
          </div>

          <button
            onClick={handleToggleAi}
            disabled={toggling}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-all duration-200 active:scale-95
                       ${isAiActive
                         ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                         : 'bg-rose-600 hover:bg-rose-500 text-white'}`}
          >
            {toggling ? (
              <RefreshCw className="w-3 h-3 animate-spin" />
            ) : (
              <Power className="w-3 h-3" />
            )}
            {toggling ? '...' : isAiActive ? 'Matikan' : 'Nyalakan'}
          </button>
        </div>
      </div>

      {/* ── Schedule ── */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <Clock className="w-3 h-3 text-sky-400" />
          <span className="text-[11px] font-semibold dark:text-slate-200 text-slate-800">Jadwal AI</span>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 gap-1 p-0.5 dark:bg-slate-900/50 bg-slate-100 rounded-md border dark:border-slate-800 border-slate-200">
          <button
            type="button"
            onClick={() => { setScheduleMode('24_7'); setScheduleSaved(false); }}
            className={`py-1 rounded text-[10px] font-medium transition-all
                       ${scheduleMode === '24_7'
                         ? 'bg-sky-500/20 text-sky-400 border border-sky-500/40'
                         : 'dark:text-slate-500 text-slate-600 dark:hover:text-slate-300 hover:text-slate-900'}`}
          >
            24/7
          </button>
          <button
            type="button"
            onClick={() => { setScheduleMode('scheduled'); setScheduleSaved(false); }}
            className={`py-1 rounded text-[10px] font-medium transition-all
                       ${scheduleMode === 'scheduled'
                         ? 'bg-sky-500/20 text-sky-400 border border-sky-500/40'
                         : 'dark:text-slate-500 text-slate-600 dark:hover:text-slate-300 hover:text-slate-900'}`}
          >
            Custom
          </button>
        </div>

        {/* Custom Schedule Details */}
        {scheduleMode === 'scheduled' && (
          <div className="p-2.5 rounded-md dark:bg-slate-900/40 bg-slate-50 border dark:border-slate-800/80 border-slate-200 space-y-2 animate-fade-in">
            {/* Time range */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[9px] text-slate-500 font-medium block mb-0.5">Mulai</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => { setStartTime(e.target.value); setScheduleSaved(false); }}
                  className="input-dark text-[11px] py-1 px-1.5 font-mono text-center w-full"
                />
              </div>
              <div>
                <label className="text-[9px] text-slate-500 font-medium block mb-0.5">Selesai</label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => { setEndTime(e.target.value); setScheduleSaved(false); }}
                  className="input-dark text-[11px] py-1 px-1.5 font-mono text-center w-full"
                />
              </div>
            </div>

            {/* Days picker */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[9px] text-slate-500 font-medium flex items-center gap-1">
                  <Calendar className="w-2.5 h-2.5" /> Hari
                </label>
                <div className="flex items-center gap-1.5 text-[8px] text-sky-400">
                  <button type="button" onClick={() => { setSelectedDays(new Set(['mon','tue','wed','thu','fri'])); setScheduleSaved(false); }} className="hover:underline">Kerja</button>
                  <span className="text-slate-700">·</span>
                  <button type="button" onClick={() => { setSelectedDays(new Set(['mon','tue','wed','thu','fri','sat','sun'])); setScheduleSaved(false); }} className="hover:underline">Semua</button>
                </div>
              </div>
              <div className="flex gap-0.5">
                {ALL_DAYS.map((d) => {
                  const active = selectedDays.has(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => toggleDay(d.id)}
                      className={`flex-1 py-0.5 rounded text-[9px] font-mono transition-all
                                 ${active
                                   ? 'bg-sky-500/20 border border-sky-500/40 text-sky-300 font-bold'
                                   : 'dark:bg-slate-800/40 bg-white border dark:border-slate-800 border-slate-300 dark:text-slate-600 text-slate-500 dark:hover:text-slate-400 hover:text-slate-900'}`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Save Schedule */}
        <button
          onClick={handleSaveSchedule}
          disabled={savingSchedule || scheduleSaved}
          className={`w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md text-[11px] font-semibold transition-all duration-200
                     ${scheduleSaved
                       ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-400'
                       : 'dark:bg-slate-800 bg-slate-100 dark:text-slate-400 text-slate-600 dark:hover:bg-slate-700 hover:bg-slate-200 border dark:border-slate-700 border-slate-300'}`}
        >
          {savingSchedule ? (
            <RefreshCw className="w-3 h-3 animate-spin" />
          ) : scheduleSaved ? (
            <Check className="w-3 h-3" />
          ) : (
            <Save className="w-3 h-3" />
          )}
          {savingSchedule ? 'Menyimpan...' : scheduleSaved ? 'Tersimpan!' : 'Simpan Jadwal'}
        </button>
      </div>
    </div>
  );
}
