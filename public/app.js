import AudioMotionAnalyzer from '/vendor/audioMotion-analyzer.js';
import {
  ParticipantEvent,
  Room,
  RoomEvent,
  Track,
} from '/vendor/livekit-client.esm.mjs';

const els = {
  joinPanel: document.querySelector('#join-panel'),
  meeting: document.querySelector('#meeting'),
  joinForm: document.querySelector('#join-form'),
  roomName: document.querySelector('#room-name'),
  displayName: document.querySelector('#display-name'),
  joinButton: document.querySelector('#join-button'),
  status: document.querySelector('#status'),
  roomLabel: document.querySelector('#room-label'),
  participantCount: document.querySelector('#participant-count'),
  grid: document.querySelector('#video-grid'),
  audioSink: document.querySelector('#audio-sink'),
  micButton: document.querySelector('#mic-button'),
  cameraButton: document.querySelector('#camera-button'),
  copyButton: document.querySelector('#copy-button'),
  leaveButton: document.querySelector('#leave-button'),
  resumeAudioButton: document.querySelector('#resume-audio-button'),
  stage: document.querySelector('#video-stage'),
  thumbnails: document.querySelector('#thumbnail-strip'),
};

let room;
let currentRoomName = '';
let spotlightKey = '';
let audioMotionContext;
const tiles = new Map();
const participants = new Map();
const audioVisualizers = new Map();

init();

function init() {
  const params = new URLSearchParams(window.location.search);
  const roomFromUrl = params.get('room');
  if (roomFromUrl) {
    els.roomName.value = roomFromUrl;
  }

  const rememberedName = window.localStorage.getItem('lk-display-name');
  if (rememberedName) {
    els.displayName.value = rememberedName;
  }

  fetch('/api/config')
    .then((res) => res.json())
    .then((config) => {
      if (!roomFromUrl && config.defaultRoom) {
        els.roomName.value = config.defaultRoom;
      }
    })
    .catch(() => {
      setStatus('Ready');
    });

  els.joinForm.addEventListener('submit', join);
  els.micButton.addEventListener('click', toggleMicrophone);
  els.cameraButton.addEventListener('click', toggleCamera);
  els.copyButton.addEventListener('click', copyRoomLink);
  els.leaveButton.addEventListener('click', leave);
  els.resumeAudioButton.addEventListener('click', startAudio);
  window.addEventListener('beforeunload', () => {
    room?.disconnect();
  });

  setStatus('Ready');
}

async function join(event) {
  event.preventDefault();
  if (room) return;

  const roomName = els.roomName.value.trim();
  const displayName = els.displayName.value.trim();
  if (!roomName || !displayName) {
    setStatus('Enter a room and display name.');
    return;
  }

  void resumeAudioMotionContext();
  setJoining(true);
  setStatus('Getting access token...');

  try {
    const tokenResponse = await fetch('/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room: roomName, name: displayName }),
    });

    if (!tokenResponse.ok) {
      const error = await tokenResponse.json().catch(() => ({}));
      throw new Error(error.error || 'Token request failed');
    }

    const { token, wsUrl, room: joinedRoom } = await tokenResponse.json();
    currentRoomName = joinedRoom;
    window.localStorage.setItem('lk-display-name', displayName);

    room = new Room({
      adaptiveStream: true,
      dynacast: true,
    });

    wireRoomEvents(room);

    setStatus('Connecting...');
    await room.connect(wsUrl, token, { autoSubscribe: true });

    els.roomLabel.textContent = currentRoomName;
    els.joinPanel.hidden = true;
    els.meeting.hidden = false;

    ensureTile(room.localParticipant, true);
    updateSpotlightLayout();
    updateParticipantCount();
    setStatus('Starting camera...');

    await room.localParticipant.enableCameraAndMicrophone();
    renderParticipant(room.localParticipant);
    room.remoteParticipants.forEach((participant) => renderParticipant(participant));

    updateControls();
    await startAudio(false);
    setStatus('Connected');
  } catch (error) {
    console.error(error);
    await leave();
    setStatus(readableError(error));
  } finally {
    setJoining(false);
  }
}

function wireRoomEvents(activeRoom) {
  activeRoom
    .on(RoomEvent.ParticipantConnected, (participant) => {
      renderParticipant(participant);
      updateParticipantCount();
    })
    .on(RoomEvent.ParticipantDisconnected, (participant) => {
      removeParticipant(participant);
      updateParticipantCount();
    })
    .on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      attachTrack(track, participant);
      renderParticipant(participant);
    })
    .on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
      detachTrack(track);
      renderParticipant(participant);
    })
    .on(RoomEvent.LocalTrackPublished, (publication) => {
      if (publication.track) {
        attachTrack(publication.track, activeRoom.localParticipant, true);
      }
      renderParticipant(activeRoom.localParticipant);
      updateControls();
    })
    .on(RoomEvent.LocalTrackUnpublished, (publication) => {
      if (publication.track) {
        detachTrack(publication.track);
      }
      renderParticipant(activeRoom.localParticipant);
      updateControls();
    })
    .on(RoomEvent.TrackMuted, (publication, participant) => {
      renderParticipant(participant);
      updateControls();
    })
    .on(RoomEvent.TrackUnmuted, (publication, participant) => {
      if (publication.track) {
        attachTrack(publication.track, participant);
      }
      renderParticipant(participant);
      updateControls();
    })
    .on(RoomEvent.AudioPlaybackStatusChanged, () => {
      updateAudioButton();
    })
    .on(RoomEvent.Reconnecting, () => setStatus('Reconnecting...'))
    .on(RoomEvent.Reconnected, () => setStatus('Connected'))
    .on(RoomEvent.Disconnected, () => {
      resetMeeting();
      setStatus('Disconnected');
    });
}

async function toggleMicrophone() {
  if (!room) return;
  const enabled = !room.localParticipant.isMicrophoneEnabled;
  els.micButton.disabled = true;
  try {
    await room.localParticipant.setMicrophoneEnabled(enabled);
  } catch (error) {
    setStatus(readableError(error));
  } finally {
    updateControls();
  }
}

async function toggleCamera() {
  if (!room) return;
  const enabled = !room.localParticipant.isCameraEnabled;
  els.cameraButton.disabled = true;
  try {
    await room.localParticipant.setCameraEnabled(enabled);
  } catch (error) {
    setStatus(readableError(error));
  } finally {
    updateControls();
    renderParticipant(room.localParticipant);
  }
}

async function copyRoomLink() {
  const url = new URL(window.location.href);
  url.searchParams.set('room', currentRoomName || els.roomName.value.trim());
  try {
    await navigator.clipboard.writeText(url.toString());
    setStatus('Room link copied');
  } catch {
    setStatus(url.toString());
  }
}

async function startAudio(showError = true) {
  if (!room) return;
  try {
    await resumeAudioMotionContext();
    await room.startAudio();
  } catch (error) {
    if (showError) setStatus(readableError(error));
  } finally {
    updateAudioButton();
  }
}

async function leave() {
  if (room) {
    room.disconnect();
  }
  resetMeeting();
}

function renderParticipant(participant) {
  if (!participant || !room) return;

  const isLocal = participant === room.localParticipant;
  const tile = ensureTile(participant, isLocal);
  const cameraPublication = participant.getTrackPublication(Track.Source.Camera);
  const micPublication = participant.getTrackPublication(Track.Source.Microphone);

  tile.querySelector('.tile-name').textContent = isLocal
    ? `${participant.name || participant.identity} (you)`
    : participant.name || participant.identity;
  tile.setAttribute(
    'aria-label',
    `Show ${participant.name || participant.identity}${isLocal ? ' (you)' : ''} in large view`,
  );

  const cameraOff = !cameraPublication || cameraPublication.isMuted || !cameraPublication.track;
  const micOff = !micPublication || micPublication.isMuted || !micPublication.track;
  tile.classList.toggle('is-camera-off', cameraOff);
  tile.querySelector('.tile-audio').textContent = micOff ? 'Muted' : 'Live';
  tile.classList.toggle('is-local', isLocal);
  syncAudioTileState(tile, participant, micOff);

  if (cameraPublication?.track && !cameraOff) {
    attachTrack(cameraPublication.track, participant, isLocal);
  } else {
    clearVideo(tile);
  }

  if (micPublication?.track) {
    attachAudioVisualizer(micPublication.track, participant, isLocal);
  } else {
    destroyAudioVisualizer(participantKey(participant));
  }
}

function ensureTile(participant, isLocal = false) {
  const key = participantKey(participant);
  if (tiles.has(key)) {
    participants.set(key, participant);
    return tiles.get(key);
  }

  participants.set(key, participant);
  const tile = document.createElement('article');
  tile.className = 'video-tile';
  tile.dataset.participant = key;
  tile.tabIndex = 0;
  tile.role = 'button';
  tile.setAttribute('aria-pressed', 'false');
  tile.innerHTML = `
    <div class="tile-media">
      <div class="avatar" aria-hidden="true"></div>
    </div>
    <footer class="tile-footer">
      <div class="audio-visualizer" aria-hidden="true"></div>
      <div class="tile-caption">
        <span class="tile-name"></span>
        <span class="tile-audio"></span>
      </div>
    </footer>
  `;

  tile.querySelector('.avatar').textContent = initials(participant.name || participant.identity);
  tile.querySelector('.tile-name').textContent = participant.name || participant.identity;
  tile.querySelector('.tile-audio').textContent = 'Muted';
  tile.addEventListener('click', () => selectSpotlight(key));
  tile.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectSpotlight(key);
    }
  });
  participant.on?.(ParticipantEvent.IsSpeakingChanged, () => {
    const micPublication = participant.getTrackPublication(Track.Source.Microphone);
    syncAudioTileState(tile, participant, !micPublication || micPublication.isMuted || !micPublication.track);
  });

  tiles.set(key, tile);
  updateSpotlightLayout();
  return tile;
}

function selectSpotlight(key) {
  if (!tiles.has(key)) return;
  spotlightKey = key;
  updateSpotlightLayout();
}

function updateSpotlightLayout() {
  if (!room || !els.stage || !els.thumbnails) return;

  if (!spotlightKey || !tiles.has(spotlightKey)) {
    spotlightKey = preferredSpotlightKey();
  }

  tiles.forEach((tile, key) => {
    const isSpotlight = key === spotlightKey;
    tile.classList.toggle('is-spotlight', isSpotlight);
    tile.setAttribute('aria-pressed', String(isSpotlight));
    const target = isSpotlight ? els.stage : els.thumbnails;
    if (tile.parentElement !== target) {
      target.append(tile);
    }
  });

  els.grid.classList.toggle('has-thumbnails', tiles.size > 1);
}

function preferredSpotlightKey() {
  if (tiles.has('local')) return 'local';
  return tiles.keys().next().value || '';
}

function attachTrack(track, participant, forceLocal = false) {
  const isLocal = forceLocal || participant === room?.localParticipant;
  if (track.kind === 'video') {
    const tile = ensureTile(participant, isLocal);
    const media = tile.querySelector('.tile-media');
    const existing = media.querySelector('video');
    if (existing?.dataset.trackSid === track.sid) return;
    clearVideo(tile);

    const element = track.attach();
    element.dataset.trackSid = track.sid || track.mediaStreamTrack?.id || '';
    element.autoplay = true;
    element.playsInline = true;
    element.muted = isLocal;
    media.append(element);
    tile.classList.remove('is-camera-off');
    return;
  }

  if (track.kind === 'audio') {
    attachAudioVisualizer(track, participant, isLocal);

    if (isLocal) return;

    const audioKey = `${participantKey(participant)}-${track.sid || track.mediaStreamTrack?.id}`;
    if (els.audioSink.querySelector(`[data-audio-key="${audioKey}"]`)) return;
    const element = track.attach();
    element.dataset.audioKey = audioKey;
    element.autoplay = true;
    els.audioSink.append(element);
  }
}

function syncAudioTileState(tile, participant, micOff = false) {
  tile.classList.toggle('is-mic-off', micOff);
  tile.classList.toggle('is-speaking', !micOff && participant.isSpeaking);
}

function attachAudioVisualizer(track, participant, isLocal = false) {
  if (!track?.mediaStreamTrack) return;

  const key = participantKey(participant);
  const tile = ensureTile(participant, isLocal);
  const container = tile.querySelector('.audio-visualizer');
  const audioCtx = getAudioMotionContext();
  const trackId = track.sid || track.mediaStreamTrack.id || '';
  const existing = audioVisualizers.get(key);

  if (!container || !audioCtx || existing?.trackId === trackId) return;

  destroyAudioVisualizer(key);

  try {
    const source = audioCtx.createMediaStreamSource(new MediaStream([track.mediaStreamTrack]));
    const analyzer = new AudioMotionAnalyzer(container, {
      source,
      audioCtx,
      alphaBars: false,
      barSpace: 0.18,
      bgAlpha: 0,
      channelLayout: 'single',
      colorMode: 'gradient',
      connectSpeakers: false,
      fftSize: 4096,
      fillAlpha: 0.86,
      frequencyScale: 'bark',
      height: container.clientHeight || undefined,
      ledBars: false,
      lineWidth: 0,
      lumiBars: true,
      maxDecibels: -30,
      maxFPS: 45,
      maxFreq: 12000,
      minDecibels: -88,
      minFreq: 45,
      mirror: 0,
      mode: 4,
      overlay: true,
      reflexAlpha: 0.28,
      reflexBright: 1.2,
      reflexFit: true,
      reflexRatio: 0.34,
      roundBars: true,
      showBgColor: false,
      showPeaks: false,
      showScaleX: false,
      showScaleY: false,
      smoothing: 0.72,
      width: container.clientWidth || undefined,
    });

    registerAudioMotionGradients(analyzer);
    analyzer.setOptions({ gradient: isLocal ? 'livekit-local' : 'livekit-remote' });
    audioVisualizers.set(key, { analyzer, source, trackId });
    tile.classList.add('has-audio-motion');
    void resumeAudioMotionContext();
  } catch (error) {
    console.warn('Audio visualizer unavailable', error);
    destroyAudioVisualizer(key);
  }
}

function registerAudioMotionGradients(analyzer) {
  analyzer.registerGradient('livekit-local', {
    bgColor: '#000',
    dir: 'h',
    colorStops: ['#17ffd2', '#3ab8ff', '#f25cff', '#ff2d86'],
  });
  analyzer.registerGradient('livekit-remote', {
    bgColor: '#000',
    dir: 'h',
    colorStops: ['#ff2d86', '#ff7043', '#ffdf31', '#79ff6c'],
  });
}

function destroyAudioVisualizer(key) {
  const visualizer = audioVisualizers.get(key);
  if (!visualizer) return;

  try {
    visualizer.analyzer.destroy();
  } catch (error) {
    console.warn('Audio visualizer cleanup failed', error);
  }

  audioVisualizers.delete(key);
  tiles.get(key)?.classList.remove('has-audio-motion');
}

function destroyAudioVisualizerForTrack(track) {
  const trackId = track.sid || track.mediaStreamTrack?.id || '';
  audioVisualizers.forEach((visualizer, key) => {
    if (visualizer.trackId === trackId) {
      destroyAudioVisualizer(key);
    }
  });
}

function destroyAllAudioVisualizers() {
  Array.from(audioVisualizers.keys()).forEach((key) => destroyAudioVisualizer(key));

  if (audioMotionContext && audioMotionContext.state !== 'closed') {
    void audioMotionContext.close();
  }
  audioMotionContext = undefined;
}

function getAudioMotionContext() {
  if (audioMotionContext && audioMotionContext.state !== 'closed') return audioMotionContext;

  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) return undefined;

  audioMotionContext = new AudioContextConstructor();
  return audioMotionContext;
}

async function resumeAudioMotionContext() {
  const audioCtx = getAudioMotionContext();
  if (!audioCtx || audioCtx.state !== 'suspended') return;

  try {
    await audioCtx.resume();
  } catch {
    // Browsers may keep AudioContext suspended until their own playback prompt is accepted.
  }
}

function detachTrack(track) {
  if (track.kind === 'audio') {
    destroyAudioVisualizerForTrack(track);
  }
  track.detach().forEach((element) => element.remove());
}

function clearVideo(tile) {
  tile.querySelectorAll('video').forEach((video) => video.remove());
}

function removeParticipant(participant) {
  const key = participantKey(participant);
  destroyAudioVisualizer(key);
  const tile = tiles.get(key);
  if (tile) {
    tile.remove();
    tiles.delete(key);
  }
  participants.delete(key);
  els.audioSink
    .querySelectorAll(`[data-audio-key^="${key}-"]`)
    .forEach((element) => element.remove());
  if (spotlightKey === key) {
    spotlightKey = preferredSpotlightKey();
  }
  updateSpotlightLayout();
}

function resetMeeting() {
  destroyAllAudioVisualizers();
  room = undefined;
  currentRoomName = '';
  spotlightKey = '';
  tiles.clear();
  participants.clear();
  els.stage.replaceChildren();
  els.thumbnails.replaceChildren();
  els.grid.classList.remove('has-thumbnails');
  els.audioSink.replaceChildren();
  els.meeting.hidden = true;
  els.joinPanel.hidden = false;
  els.resumeAudioButton.hidden = true;
  updateParticipantCount();
  updateControls();
}

function updateParticipantCount() {
  if (!room) {
    els.participantCount.textContent = '0 participants';
    return;
  }
  const count = room.remoteParticipants.size + 1;
  els.participantCount.textContent = `${count} participant${count === 1 ? '' : 's'}`;
}

function updateControls() {
  if (!room) {
    els.micButton.disabled = true;
    els.cameraButton.disabled = true;
    return;
  }

  els.micButton.disabled = false;
  els.cameraButton.disabled = false;

  const micOn = room.localParticipant.isMicrophoneEnabled;
  const cameraOn = room.localParticipant.isCameraEnabled;
  els.micButton.classList.toggle('is-off', !micOn);
  els.cameraButton.classList.toggle('is-off', !cameraOn);
  els.micButton.querySelector('.control-label').textContent = micOn ? 'Mic on' : 'Mic off';
  els.cameraButton.querySelector('.control-label').textContent = cameraOn ? 'Camera on' : 'Camera off';
}

function updateAudioButton() {
  els.resumeAudioButton.hidden = !room || room.canPlayAudio;
}

function setJoining(isJoining) {
  els.joinButton.disabled = isJoining;
  els.joinButton.textContent = isJoining ? 'Joining...' : 'Join room';
}

function setStatus(message) {
  els.status.textContent = message;
}

function participantKey(participant) {
  if (participant === room?.localParticipant) return 'local';
  return participant.sid || participant.identity;
}

function initials(value) {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'U';
}

function readableError(error) {
  const message = error?.message || String(error);
  if (/Permission|denied|NotAllowed/i.test(message)) {
    return 'Camera or microphone permission was blocked.';
  }
  if (/secure|https|getUserMedia|mediaDevices/i.test(message)) {
    return 'Open the app with trusted HTTPS to use camera and microphone.';
  }
  return message;
}
