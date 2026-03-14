import { Mic, X, Check } from "lucide-react";
import { formatRecordingDuration } from "@/hooks/useAudioRecorder";

interface VoiceRecordingUIProps {
  isRecording: boolean;
  audioLevel: number;
  duration: number;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function VoiceRecordingUI({
  audioLevel,
  duration,
  onCancel,
  onConfirm,
}: VoiceRecordingUIProps) {
  return (
    <div className="flex min-h-10 items-center justify-between rounded-lg bg-red-50 p-2.5 dark:bg-red-900/20">
      <div className="flex flex-1 items-center gap-3">
        <div className="flex items-center gap-1 animate-pulse">
          <Mic className="h-4 w-4 text-red-500" />
        </div>
        <div className="flex flex-1 items-center gap-1">
          {[...Array(12)].map((_, i) => (
            <div
              key={i}
              className={`w-1 bg-red-500 rounded-full transition-all duration-150 ${
                i < audioLevel * 12 ? "h-4" : "h-1"
              }`}
            />
          ))}
        </div>
        <span className="text-sm font-semibold text-red-600 dark:text-red-400">
          {formatRecordingDuration(duration)}
        </span>
      </div>
      <div className="flex gap-2">
        <button
          onClick={onCancel}
          className="rounded-full p-1.5 transition-colors duration-200 hover:bg-red-200 active:scale-95 dark:hover:bg-red-800"
          title="Cancel recording"
        >
          <X className="h-4 w-4 text-red-600 dark:text-red-400" />
        </button>
        <button
          onClick={onConfirm}
          className="rounded-full p-1.5 transition-colors duration-200 hover:bg-green-200 active:scale-95 dark:hover:bg-green-800"
          title="Confirm recording"
        >
          <Check className="h-4 w-4 text-green-600 dark:text-green-400" />
        </button>
      </div>
    </div>
  );
}
