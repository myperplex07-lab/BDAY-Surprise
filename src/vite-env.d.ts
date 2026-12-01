/// <reference types="vite/client" />

declare module '*.glsl' {
  const value: string;
  export default value;
}

interface Navigator {
  wakeLock?: {
    request(type: 'screen'): Promise<WakeLockSentinel>;
  };
  vibrate?(pattern: number | number[]): boolean;
}

interface WakeLockSentinel {
  released: boolean;
  type: string;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: EventListener): void;
  removeEventListener(type: 'release', listener: EventListener): void;
}
