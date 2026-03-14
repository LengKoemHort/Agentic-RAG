"use client";

// Simple event-based session manager without external dependencies
let sessionExpiredListeners: Array<() => void> = [];

export const onSessionExpired = (callback: () => void) => {
    sessionExpiredListeners.push(callback);

    // Return unsubscribe function
    return () => {
        sessionExpiredListeners = sessionExpiredListeners.filter(cb => cb !== callback);
    };
};

export const triggerSessionExpired = () => {
    sessionExpiredListeners.forEach(callback => callback());
};
