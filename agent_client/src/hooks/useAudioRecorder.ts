import { useState, useRef, useCallback, useEffect } from "react";

interface UseAudioRecorderOptions {
    onRecordingComplete?: (blob: Blob, duration: number) => void;
    onError?: (error: Error) => void;
    apiBaseUrl?: string;
}

interface UseAudioRecorderReturn {
    isRecording: boolean;
    audioLevel: number;
    duration: number;
    startRecording: () => Promise<void>;
    stopRecording: () => Promise<void>;
    cancelRecording: () => void;
}

/**
 * Custom hook for managing audio recording in the browser.
 * The chat flow already uploads the recorded blob to the backend after recording.
 */
export function useAudioRecorder(
    options: UseAudioRecorderOptions = {}
): UseAudioRecorderReturn {
    const [isRecording, setIsRecording] = useState(false);
    const [audioLevel, setAudioLevel] = useState(0);
    const [duration, setDuration] = useState(0);

    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const audioContextRef = useRef<AudioContext | null>(null);
    const analyserRef = useRef<AnalyserNode | null>(null);
    const animationRef = useRef<number | undefined>(undefined);
    const recordStartTimeRef = useRef<number>(0);
    const audioChunksRef = useRef<Blob[]>([]);
    const streamRef = useRef<MediaStream | null>(null);

    const closeAudioContext = useCallback(async () => {
        if (audioContextRef.current && audioContextRef.current.state !== "closed") {
            await audioContextRef.current.close();
        }
        audioContextRef.current = null;
        analyserRef.current = null;
    }, []);

    const stopStreamTracks = useCallback(() => {
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
    }, []);

    const updateAudioLevel = useCallback(() => {
        if (!analyserRef.current) {
            return;
        }

        const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
        analyserRef.current.getByteFrequencyData(dataArray);
        const average = dataArray.reduce((sum, value) => sum + value, 0) / dataArray.length;

        setAudioLevel(Math.min(average / 128, 1));
        setDuration((Date.now() - recordStartTimeRef.current) / 1000);
        animationRef.current = requestAnimationFrame(updateAudioLevel);
    }, []);

    const startRecording = useCallback(async () => {
        try {
            if (
                typeof window === "undefined" ||
                !navigator.mediaDevices?.getUserMedia ||
                typeof MediaRecorder === "undefined"
            ) {
                throw new Error("Audio recording is not supported in this browser.");
            }

            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            streamRef.current = stream;
            recordStartTimeRef.current = Date.now();
            audioChunksRef.current = [];

            if (!audioContextRef.current || audioContextRef.current.state === "closed") {
                audioContextRef.current = new AudioContext();
            }

            if (audioContextRef.current.state === "suspended") {
                await audioContextRef.current.resume();
            }

            analyserRef.current = audioContextRef.current.createAnalyser();
            analyserRef.current.fftSize = 256;

            const source = audioContextRef.current.createMediaStreamSource(stream);
            source.connect(analyserRef.current);

            const preferredMimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
                ? "audio/webm;codecs=opus"
                : undefined;

            mediaRecorderRef.current = preferredMimeType
                ? new MediaRecorder(stream, { mimeType: preferredMimeType })
                : new MediaRecorder(stream);

            mediaRecorderRef.current.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    audioChunksRef.current.push(event.data);
                }
            };

            mediaRecorderRef.current.start();
            setIsRecording(true);
            setAudioLevel(0);
            setDuration(0);
            updateAudioLevel();
        } catch (error) {
            stopStreamTracks();
            await closeAudioContext();

            const err =
                error instanceof Error ? error : new Error("Failed to access microphone");
            options.onError?.(err);
        }
    }, [closeAudioContext, options, stopStreamTracks, updateAudioLevel]);

    const stopRecording = useCallback(async () => {
        return new Promise<void>((resolve) => {
            if (!mediaRecorderRef.current || !isRecording) {
                resolve();
                return;
            }

            const recorder = mediaRecorderRef.current;
            const recordedDuration = duration;

            recorder.onstop = () => {
                const audioBlob = new Blob(audioChunksRef.current, {
                    type: recorder.mimeType || "audio/webm",
                });
                options.onRecordingComplete?.(audioBlob, recordedDuration);
                audioChunksRef.current = [];
                mediaRecorderRef.current = null;
                resolve();
            };

            recorder.stop();
            setIsRecording(false);
            setAudioLevel(0);
            setDuration(0);

            if (animationRef.current) {
                cancelAnimationFrame(animationRef.current);
                animationRef.current = undefined;
            }

            stopStreamTracks();
            void closeAudioContext();
        });
    }, [closeAudioContext, duration, isRecording, options, stopStreamTracks]);

    const cancelRecording = useCallback(() => {
        if (!mediaRecorderRef.current || !isRecording) {
            return;
        }

        mediaRecorderRef.current.stop();
        mediaRecorderRef.current = null;
        audioChunksRef.current = [];
        setIsRecording(false);
        setAudioLevel(0);
        setDuration(0);

        if (animationRef.current) {
            cancelAnimationFrame(animationRef.current);
            animationRef.current = undefined;
        }

        stopStreamTracks();
        void closeAudioContext();
    }, [closeAudioContext, isRecording, stopStreamTracks]);

    useEffect(() => {
        return () => {
            if (animationRef.current) {
                cancelAnimationFrame(animationRef.current);
            }
            stopStreamTracks();
            void closeAudioContext();
        };
    }, [closeAudioContext, stopStreamTracks]);

    return {
        isRecording,
        audioLevel,
        duration,
        startRecording,
        stopRecording,
        cancelRecording,
    };
}

/**
 * Format recording duration to MM:SS
 */
export function formatRecordingDuration(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
}
