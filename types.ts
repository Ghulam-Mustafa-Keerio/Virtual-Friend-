
export interface TranscriptionPart {
  text: string;
  isUser: boolean;
  timestamp: Date;
}

export enum CallStatus {
  IDLE = 'IDLE',
  CONNECTING = 'CONNECTING',
  ACTIVE = 'ACTIVE',
  ERROR = 'ERROR'
}
