export interface IRtcSdp {
  type: 'offer' | 'answer';
  sdp: string;
}

export interface IRtcIceCandidate {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
}
