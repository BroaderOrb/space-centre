/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly TIMELINE_DATA_SOURCE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
