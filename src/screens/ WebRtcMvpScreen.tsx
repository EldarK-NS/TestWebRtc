import React, { useMemo, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { RTCView } from 'react-native-webrtc';
import type { MediaStream } from 'react-native-webrtc';
import { createRoom, ICallRefs, joinRoom } from '../webrtc/ webrtcFirestore.ts';


export function WebRtcMvpScreen(): React.JSX.Element {
  const callRef = useRef<ICallRefs | null>(null);

  const [roomIdInput, setRoomIdInput] = useState('');
  const [roomId, setRoomId] = useState<string | null>(null);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  const localUrl = useMemo(() => (localStream ? localStream.toURL() : null), [localStream]);
  const remoteUrl = useMemo(() => (remoteStream ? remoteStream.toURL() : null), [remoteStream]);

  const onCreateRoom = async () => {
    if (callRef.current) return;

    try {
      const call = await createRoom((s) => setRemoteStream(s));
      callRef.current = call;

      setLocalStream(call.localStream);
      setRoomId(call.roomId);
      setRoomIdInput(call.roomId);
    } catch (e: any) {
      Alert.alert('Create room error', e?.message ?? 'Unknown error');
    }
  };

  const onJoinRoom = async () => {
    if (callRef.current) return;

    const id = roomIdInput.trim();
    if (!id) {
      Alert.alert('Enter room id');
      return;
    }

    try {
      const call = await joinRoom(id, (s) => setRemoteStream(s));
      callRef.current = call;

      setLocalStream(call.localStream);
      setRoomId(id);
    } catch (e: any) {
      Alert.alert('Join error', e?.message ?? 'Unknown error');
    }
  };

  const onHangup = async () => {
    const call = callRef.current;
    if (!call) return;

    callRef.current = null;

    try {
      await call.cleanup();
    } catch {}

    setRoomId(null);
    setRoomIdInput('');
    setLocalStream(null);
    setRemoteStream(null);
  };

  return (
    <View style={styles.root}>
      <Text style={styles.title}>WebRTC + Firebase MVP (1:1)</Text>

      <View style={styles.controls}>
        <TextInput
          style={styles.input}
          placeholder="Room ID"
          value={roomIdInput}
          onChangeText={setRoomIdInput}
          autoCapitalize="none"
          autoCorrect={false}
        />

        <View style={styles.row}>
          <TouchableOpacity style={styles.btn} onPress={onCreateRoom}>
            <Text style={styles.btnText}>Create room</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.btn} onPress={onJoinRoom}>
            <Text style={styles.btnText}>Join room</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.btn, styles.btnDanger]} onPress={onHangup}>
            <Text style={styles.btnText}>Hang up</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.hint}>
          Current room: <Text style={styles.bold}>{roomId ?? '-'}</Text>
        </Text>
      </View>

      <View style={styles.videos}>
        <View style={styles.videoBox}>
          <Text style={styles.videoLabel}>Local</Text>
          {localUrl ? (
            <RTCView streamURL={localUrl} style={styles.video} objectFit="cover" mirror />
          ) : (
            <View style={[styles.video, styles.placeholder]} />
          )}
        </View>

        <View style={styles.videoBox}>
          <Text style={styles.videoLabel}>Remote</Text>
          {remoteUrl ? (
            <RTCView streamURL={remoteUrl} style={styles.video} objectFit="cover" />
          ) : (
            <View style={[styles.video, styles.placeholder]} />
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingTop: 60, paddingHorizontal: 16 },
  title: { fontSize: 18, fontWeight: '700', marginBottom: 12 },

  controls: { gap: 10, marginBottom: 12 },
  input: { height: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },

  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  btn: {
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDanger: { borderWidth: 1 },
  btnText: { fontWeight: '600' },

  hint: { marginTop: 4 },
  bold: { fontWeight: '700' },

  videos: { flex: 1, gap: 12 },
  videoBox: { flex: 1 },
  videoLabel: { marginBottom: 6, fontWeight: '600' },
  video: { width: '100%', height: '100%', borderRadius: 12 },
  placeholder: { borderWidth: 1, borderRadius: 12 },
});
