import { useState, useRef, useCallback, useEffect } from "react";
import { logger } from "@/lib/logger";

interface UseAudioPlayerOptions {
    onEnded?: () => void;
    onError?: (error: Error) => void;
}

interface UseAudioPlayerReturn {
    isPlaying: boolean;
    currentTime: number;
    duration: number;
    progress: number;
    togglePlayback: (audioSrc: string | Blob) => void;
    pause: () => void;
    cleanup: () => void;
}

/**
 * Custom hook for managing audio playback
 */
export function useAudioPlayer(options: UseAudioPlayerOptions = {}): UseAudioPlayerReturn {
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const objectUrlRef = useRef<string | null>(null);

    const cleanup = useCallback(() => {
        if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current = null;
        }
        if (objectUrlRef.current) {
            URL.revokeObjectURL(objectUrlRef.current);
            objectUrlRef.current = null;
        }
        setIsPlaying(false);
        setCurrentTime(0);
    }, []);

    const pause = useCallback(() => {
        if (audioRef.current) {
            audioRef.current.pause();
            setIsPlaying(false);
        }
    }, []);

    const togglePlayback = useCallback((audioSrc: string | Blob) => {
        // If already playing, pause
        if (audioRef.current && isPlaying) {
            pause();
            return;
        }

        // If paused, resume
        if (audioRef.current && !isPlaying) {
            audioRef.current.play()
                .then(() => setIsPlaying(true))
                .catch((error) => {
                    logger.error('audio', "Failed to resume audio:", error);
                    options.onError?.(error);
                    setIsPlaying(false);
                });
            return;
        }

        // Create new audio element
        let src: string;
        if (audioSrc instanceof Blob) {
            src = URL.createObjectURL(audioSrc);
            objectUrlRef.current = src;
        } else {
            src = audioSrc;
        }

        const audio = new Audio(src);
        audioRef.current = audio;

        audio.onloadedmetadata = () => {
            setDuration(audio.duration);
        };

        audio.ontimeupdate = () => {
            setCurrentTime(audio.currentTime);
        };

        audio.onended = () => {
            setIsPlaying(false);
            setCurrentTime(0);
            options.onEnded?.();
            cleanup();
        };

        audio.onerror = () => {
            const error = new Error("Failed to load or play audio");
            options.onError?.(error);
            cleanup();
        };

        audio.play()
            .then(() => setIsPlaying(true))
            .catch((error) => {
                logger.error('audio', "Failed to play audio:", error);
                options.onError?.(error);
                cleanup();
            });
    }, [isPlaying, pause, cleanup, options]);

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            cleanup();
        };
    }, [cleanup]);

    const progress = duration > 0 ? (currentTime / duration) * 100 : 0;

    return {
        isPlaying,
        currentTime,
        duration,
        progress,
        togglePlayback,
        pause,
        cleanup,
    };
}

/**
 * Format seconds to MM:SS
 */
export function formatAudioTime(seconds: number): string {
    if (!seconds || isNaN(seconds) || !isFinite(seconds)) {
        return "0:00";
    }
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
}
