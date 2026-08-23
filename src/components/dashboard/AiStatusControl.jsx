import { useState } from 'react';
import { Cpu, Power, RefreshCw } from 'lucide-react';
import { toggleCameraAiStatus } from '../../services/api';

export default function AiStatusControl({ camera, onUpdated }) {
  const [isActive, setIsActive] = useState(camera.is_ai_active ?? camera.is_active ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleToggle = async () => {
    const nextState = !isActive;
    setSaving(true);
    setError('');
    const result = await toggleCameraAiStatus(camera.id, nextState);
    setSaving(false);
    if (!result) {
      setError('Status AI gagal diperbarui.');
      return;
    }
    setIsActive(nextState);
    onUpdated?.({ is_ai_active: nextState, is_active: nextState });
  };

  return (
    <div className="space-y-2">
      <div className={`p-3 rounded-lg border ${isActive ? 'bg-emerald-500/10 border-emerald-500/25' : 'bg-rose-500/10 border-rose-500/25'}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Cpu className={isActive ? 'w-4 h-4 text-emerald-500' : 'w-4 h-4 text-rose-500'} />
            <div>
              <p className="text-[11px] font-bold dark:text-slate-100 text-slate-800">AI Monitoring</p>
              <p className="text-[9px] text-slate-500">{isActive ? 'YOLO aktif' : 'Dijeda'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleToggle}
            disabled={saving}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 text-white disabled:opacity-60 ${isActive ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600 hover:bg-rose-500'}`}
          >
            {saving ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Power className="w-3 h-3" />}
            {saving ? 'Menyimpan...' : isActive ? 'Matikan' : 'Nyalakan'}
          </button>
        </div>
      </div>
      {error && <p className="text-[10px] text-rose-500">{error}</p>}
    </div>
  );
}
