import { useState, useRef, useCallback, useEffect } from "react";

interface UseAudioRecorderOptions {
    onRecordingComplete?: (blob: Blob, duration: number) => void;
    onError?: (error: Error) => void;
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
 * Custom hook for managing audio recording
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

    const closeAudioContext = useCallback(async () => {
        if (audioContextRef.current && audioContextRef.current.state !== "closed") {
            await audioContextRef.current.close();
            audioContextRef.current = null;
        }
    }, []);

    const updateAudioLevel = useCallback(() => {
        if (analyserRef.current) {
            const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
            analyserRef.current.getByteFrequencyData(dataArray);
            const average = dataArray.reduce((a, b) => a + b) / dataArray.length;
            setAudioLevel(Math.min(average / 128, 1));
            setDuration((Date.now() - recordStartTimeRef.current) / 1000);
            animationRef.current = requestAnimationFrame(updateAudioLevel);
        }
    }, []);

    const startRecording = useCallback(async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            recordStartTimeRef.current = Date.now();
            audioChunksRef.current = [];

            if (!audioContextRef.current || audioContextRef.current.state === "closed") {
                audioContextRef.current = new AudioContext();
            }

            analyserRef.current = audioContextRef.current.createAnalyser();
            const source = audioContextRef.current.createMediaStreamSource(stream);
            source.connect(analyserRef.current);
            analyserRef.current.fftSize = 256;

            mediaRecorderRef.current = new MediaRecorder(stream);
            mediaRecorderRef.current.ondataavailable = (event) => {
                if (event.data.size > 0) audioChunksRef.current.push(event.data);
            };

            mediaRecorderRef.current.start();
            setIsRecording(true);
            updateAudioLevel();
        } catch (error) {
            const err = error instanceof Error ? error : new Error("Failed to access microphone");
            options.onError?.(err);
            throw err;
        }
    }, [updateAudioLevel, options]);

    const stopRecording = useCallback(async () => {
        return new Promise<void>((resolve) => {
            if (mediaRecorderRef.current && isRecording) {
                const recordedDuration = duration;

                mediaRecorderRef.current.onstop = () => {
                    const audioBlob = new Blob(audioChunksRef.current, {
                        type: "audio/webm",
                    });
                    options.onRecordingComplete?.(audioBlob, recordedDuration);
                    resolve();
                };

                mediaRecorderRef.current.stop();
                setIsRecording(false);
                setAudioLevel(0);
                setDuration(0);

                if (animationRef.current) {
                    cancelAnimationFrame(animationRef.current);
                }

                if (mediaRecorderRef.current.stream) {
                    mediaRecorderRef.current.stream
                        .getTracks()
                        .forEach((track) => track.stop());
                }

                closeAudioContext();
            } else {
                resolve();
            }
        });
    }, [isRecording, duration, closeAudioContext, options]);

    const cancelRecording = useCallback(() => {
        if (mediaRecorderRef.current && isRecording) {
            mediaRecorderRef.current.stop();
            setIsRecording(false);
            setAudioLevel(0);
            setDuration(0);

            if (animationRef.current) {
                cancelAnimationFrame(animationRef.current);
            }

            if (mediaRecorderRef.current.stream) {
                mediaRecorderRef.current.stream
                    .getTracks()
                    .forEach((track) => track.stop());
            }

            closeAudioContext();
            audioChunksRef.current = [];
        }
    }, [isRecording, closeAudioContext]);

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            if (animationRef.current) {
                cancelAnimationFrame(animationRef.current);
            }
            closeAudioContext();
        };
    }, [closeAudioContext]);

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
