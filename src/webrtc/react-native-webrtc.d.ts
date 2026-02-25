import 'react-native-webrtc';

declare module 'react-native-webrtc' {
  interface RTCPeerConnection {
    onicecandidate: ((event: { candidate: RTCIceCandidate | null }) => void) | null;
    ontrack: ((event: { streams: MediaStream[]; track: MediaStreamTrack }) => void) | null;

    // если надо:
    oniceconnectionstatechange: (() => void) | null;
    onicegatheringstatechange: (() => void) | null;
    onsignalingstatechange: (() => void) | null;
    onconnectionstatechange: (() => void) | null;
  }
}
