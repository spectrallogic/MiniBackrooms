/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly BASE_URL: string;
}

declare const __MB_BUILD__: string;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
