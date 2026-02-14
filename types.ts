
export interface UploadedFile {
  id: string;
  name: string;
  type: string;
  content: string; // Text content or Base64
  preview?: string;
}

export interface TranscriptionItem {
  role: 'user' | 'model';
  text: string;
}

export enum SessionStatus {
  IDLE = 'idle',
  CONNECTING = 'connecting',
  ACTIVE = 'active',
  ERROR = 'error'
}
