import firestore from '@react-native-firebase/firestore';
import {
  RTCPeerConnection,
  mediaDevices,
  RTCSessionDescription,
  RTCIceCandidate,
  MediaStream,
} from 'react-native-webrtc';
import { IRtcIceCandidate, IRtcSdp } from './types.ts';
import { RTC_CONFIGURATION } from './rtcConfig.ts';


export interface ICallRefs {
  pc: RTCPeerConnection;
  localStream: MediaStream;
  remoteStream: MediaStream;
  roomId: string;
  cleanup: () => Promise<void>;
}

type TRtcIceCandidateEvent = { candidate?: RTCIceCandidate | null };
type TRtcTrackEvent = { streams?: MediaStream[]; track?: any };

function setPcHandler(pc: RTCPeerConnection, name: string, handler: any): void {
  (pc as any)[name] = handler;
}

async function getLocalStream(): Promise<MediaStream> {
  const stream = await mediaDevices.getUserMedia({
    audio: true,
    video: {
      facingMode: 'user',
      frameRate: 30,
      width: 640,
      height: 360,
    },
  });

  return stream;
}

function attachPeerConnectionDebug(pc: RTCPeerConnection): void {
  const p = pc as any;

  setPcHandler(pc, 'oniceconnectionstatechange', () => {
    console.log('[webrtc] iceConnectionState:', pc.iceConnectionState);
  });

  setPcHandler(pc, 'onicegatheringstatechange', () => {
    console.log('[webrtc] iceGatheringState:', pc.iceGatheringState);
  });

  setPcHandler(pc, 'onsignalingstatechange', () => {
    console.log('[webrtc] signalingState:', p.signalingState);
  });

  setPcHandler(pc, 'onconnectionstatechange', () => {
    console.log('[webrtc] connectionState:', p.connectionState);
  });
}

function attachTrackHandler(
  pc: RTCPeerConnection,
  remoteStream: MediaStream,
  onRemoteStream: (s: MediaStream) => void
): void {
  setPcHandler(pc, 'ontrack', (event: TRtcTrackEvent) => {
    const incoming = event.streams?.[0];

    if (incoming) {
      incoming.getTracks().forEach((t) => remoteStream.addTrack(t));
    } else if (event.track) {
      remoteStream.addTrack(event.track);
    }

    onRemoteStream(remoteStream);
  });
}

/**
 * candidatesRef — это roomRef.collection('callerCandidates'|'calleeCandidates')
 * У RNFirebase типы могут отличаться, поэтому для MVP держим any.
 */
function attachIceCandidateHandler(
  pc: RTCPeerConnection,
  candidatesRef: any
): void {
  setPcHandler(pc, 'onicecandidate', (event: TRtcIceCandidateEvent) => {
    if (!event.candidate) return;

    const c: IRtcIceCandidate = {
      candidate: event.candidate.candidate,
      sdpMid: event.candidate.sdpMid,
      sdpMLineIndex: event.candidate.sdpMLineIndex,
    };

    void candidatesRef.add(c);
  });
}

export async function createRoom(
  onRemoteStream: (s: MediaStream) => void
): Promise<ICallRefs> {
  const roomRef = firestore().collection('rooms').doc();
  const roomId = roomRef.id;

  const pc = new RTCPeerConnection(RTC_CONFIGURATION as any);
  attachPeerConnectionDebug(pc);

  const localStream = await getLocalStream();
  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));

  const remoteStream = new MediaStream();
  attachTrackHandler(pc, remoteStream, onRemoteStream);

  // ICE кандидаты caller → Firestore
  const callerCandidatesRef = roomRef.collection('callerCandidates');
  attachIceCandidateHandler(pc, callerCandidatesRef);

  // Offer
  const offer = await pc.createOffer({
    offerToReceiveAudio: true,
    offerToReceiveVideo: true,
  });

  await pc.setLocalDescription(offer);

  const offerPayload: IRtcSdp = { type: 'offer', sdp: offer.sdp ?? '' };

  await roomRef.set({
    offer: offerPayload,
    createdAt: firestore.FieldValue.serverTimestamp(),
  });

  console.log('[webrtc] room created:', roomId);

  // Слушаем answer
  const unsubRoom = roomRef.onSnapshot(async (snap) => {
    const data = snap.data() as { answer?: IRtcSdp } | undefined;
    if (!data?.answer?.sdp) return;

    // currentRemoteDescription нет в d.ts → проверяем через any
    const hasRemote = Boolean((pc as any).currentRemoteDescription);

    if (!hasRemote) {
      console.log('[webrtc] got answer');
      await pc.setRemoteDescription(new RTCSessionDescription(data.answer as any));
    }
  });

  // Слушаем ICE кандидаты callee → добавляем в pc
  const unsubCalleeCandidates = roomRef
    .collection('calleeCandidates')
    .onSnapshot((snapshot) => {
      snapshot.docChanges().forEach(async (change) => {
        if (change.type !== 'added') return;

        const data = change.doc.data() as IRtcIceCandidate;

        try {
          await pc.addIceCandidate(
            new RTCIceCandidate({
              candidate: data.candidate,
              sdpMid: data.sdpMid ?? undefined,
              sdpMLineIndex: data.sdpMLineIndex ?? undefined,
            })
          );
        } catch (e) {
          console.log('[webrtc] addIceCandidate(callee) error:', e);
        }
      });
    });

  const cleanup = async () => {
    console.log('[webrtc] cleanup room:', roomId);

    unsubRoom();
    unsubCalleeCandidates();

    try {
      setPcHandler(pc, 'onicecandidate', null);
      setPcHandler(pc, 'ontrack', null);

      localStream.getTracks().forEach((t) => t.stop());
      remoteStream.getTracks().forEach((t) => t.stop());

      pc.close();
    } catch {}

    // Удаляем кандидаты и комнату
    const callerCandidates = await roomRef.collection('callerCandidates').get();
    await Promise.all(callerCandidates.docs.map((d) => d.ref.delete()));

    const calleeCandidates = await roomRef.collection('calleeCandidates').get();
    await Promise.all(calleeCandidates.docs.map((d) => d.ref.delete()));

    await roomRef.delete();
  };

  return { pc, localStream, remoteStream, roomId, cleanup };
}

export async function joinRoom(
  roomId: string,
  onRemoteStream: (s: MediaStream) => void
): Promise<ICallRefs> {
  const roomRef = firestore().collection('rooms').doc(roomId);
  const roomSnap = await roomRef.get();

  if (!roomSnap.exists) {
    throw new Error('Room not found');
  }

  const roomData = roomSnap.data() as { offer?: IRtcSdp } | undefined;
  if (!roomData?.offer?.sdp) {
    throw new Error('Room has no offer');
  }

  const pc = new RTCPeerConnection(RTC_CONFIGURATION as any);
  attachPeerConnectionDebug(pc);

  const localStream = await getLocalStream();
  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));

  const remoteStream = new MediaStream();
  attachTrackHandler(pc, remoteStream, onRemoteStream);

  // ICE кандидаты callee → Firestore
  const calleeCandidatesRef = roomRef.collection('calleeCandidates');
  attachIceCandidateHandler(pc, calleeCandidatesRef);

  // Устанавливаем offer как remote
  await pc.setRemoteDescription(new RTCSessionDescription(roomData.offer as any));

  // Создаём answer
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);

  const answerPayload: IRtcSdp = { type: 'answer', sdp: answer.sdp ?? '' };
  await roomRef.update({ answer: answerPayload });

  console.log('[webrtc] joined room:', roomId);

  // Слушаем ICE кандидаты caller → добавляем в pc
  const unsubCallerCandidates = roomRef
    .collection('callerCandidates')
    .onSnapshot((snapshot) => {
      snapshot.docChanges().forEach(async (change) => {
        if (change.type !== 'added') return;

        const data = change.doc.data() as IRtcIceCandidate;

        try {
          await pc.addIceCandidate(
            new RTCIceCandidate({
              candidate: data.candidate,
              sdpMid: data.sdpMid ?? undefined,
              sdpMLineIndex: data.sdpMLineIndex ?? undefined,
            })
          );
        } catch (e) {
          console.log('[webrtc] addIceCandidate(caller) error:', e);
        }
      });
    });

  const cleanup = async () => {
    console.log('[webrtc] cleanup (callee) room:', roomId);

    unsubCallerCandidates();

    try {
      setPcHandler(pc, 'onicecandidate', null);
      setPcHandler(pc, 'ontrack', null);

      localStream.getTracks().forEach((t) => t.stop());
      remoteStream.getTracks().forEach((t) => t.stop());

      pc.close();
    } catch {}

    // Для MVP callee чистит только свои candidates
    const calleeCandidates = await roomRef.collection('calleeCandidates').get();
    await Promise.all(calleeCandidates.docs.map((d) => d.ref.delete()));
  };

  return { pc, localStream, remoteStream, roomId, cleanup };
}
