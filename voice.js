/* ============================================================
   voice.js — Continuous voice conversation mode for Ellen
   Relies on window.ellen (created in index.html)
   Uses Web Speech API (Chrome / Edge / Safari 15+)
   ============================================================ */

(function () {
    'use strict';

    console.log('[voice.js] loaded');

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const synth = window.speechSynthesis;

    // ---------- state ----------
    const state = {
        supported: !!SR && !!synth,
        conversationMode: false,
        listening: false,
        speaking: false,
        waitingForReply: false,
        recognition: null,
        silenceTimer: null,
        finalTranscript: '',
        manualStop: false
    };

    const SILENCE_MS = 1200;   // how long to wait after speech before sending

    // ---------- wait for ellen ----------
    function waitForEllen(cb, tries = 0) {
        if (window.ellen && window.ellen.addMessage) return cb(window.ellen);
        if (tries > 100) {
            console.error('[voice.js] gave up waiting for window.ellen');
            return;
        }
        setTimeout(() => waitForEllen(cb, tries + 1), 30);
    }

    // ---------- UI ----------
    function ensureIndicator() {
        let el = document.getElementById('voiceIndicator');
        if (el) return el;

        el = document.createElement('div');
        el.id = 'voiceIndicator';
        el.className = 'voice-indicator';
        el.innerHTML = `
            <div class="voice-bars">
                <span></span><span></span><span></span><span></span>
            </div>
            <div class="voice-label">Listening…</div>
            <button class="voice-stop" id="voiceStop" title="Stop voice mode">
                <i class="fas fa-xmark"></i>
            </button>
        `;
        document.body.appendChild(el);
        return el;
    }

    function setVoiceLabel(text) {
        const el = ensureIndicator();
        const label = el.querySelector('.voice-label');
        if (label) label.textContent = text;
    }

    function showIndicator(kind) {
        const el = ensureIndicator();
        el.classList.add('visible');
        el.classList.remove('state-listening', 'state-thinking', 'state-speaking');
        el.classList.add('state-' + kind);
        setVoiceLabel({
            listening: 'Listening… speak now',
            thinking:  'Thinking…',
            speaking:  'Ellen is speaking…'
        }[kind] || 'Voice mode');
    }

    function hideIndicator() {
        const el = document.getElementById('voiceIndicator');
        if (el) el.classList.remove('visible');
    }

    function syncButton() {
        const btn = document.getElementById('voiceModeBtn');
        if (!btn) return;
        btn.classList.toggle('active', state.conversationMode);
    }

    // ---------- recognition setup ----------
    function buildRecognition() {
        if (!SR) return null;
        const r = new SR();
        r.continuous = true;
        r.interimResults = true;
        r.lang = navigator.language || 'en-US';

        r.onstart = () => {
            state.listening = true;
            if (state.conversationMode) showIndicator('listening');
        };

        r.onresult = (event) => {
            let interim = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const res = event.results[i];
                if (res.isFinal) {
                    state.finalTranscript += res[0].transcript + ' ';
                } else {
                    interim += res[0].transcript;
                }
            }

            // Echo into the textarea for visual feedback
            const input = document.getElementById('userInput');
            if (input) {
                input.value = (state.finalTranscript + interim).trim();
                window.ellen?.autoResizeTextarea?.(input);
            }

            // Restart silence timer every time we hear something
            if (state.silenceTimer) clearTimeout(state.silenceTimer);
            state.silenceTimer = setTimeout(commitUtterance, SILENCE_MS);
        };

        r.onerror = (e) => {
            // 'no-speech' and 'aborted' fire constantly — ignore them
            if (e.error !== 'no-speech' && e.error !== 'aborted') {
                console.warn('[voice.js] STT error:', e.error);
            }
            if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
                window.ellen?.showNotification?.('Microphone permission denied.', 'error');
                stopConversation();
            }
        };

        r.onend = () => {
            state.listening = false;
            // Only auto-restart if we're still meant to be in conversation mode
            if (state.conversationMode && !state.manualStop
                && !state.speaking && !state.waitingForReply) {
                setTimeout(() => {
                    if (state.conversationMode && !state.speaking && !state.waitingForReply) {
                        try { r.start(); } catch (_) {}
                    }
                }, 250);
            }
        };

        return r;
    }

    function safeStopRecognition() {
        if (!state.recognition) return;
        try { state.recognition.stop(); } catch (_) {}
    }

    function safeStartRecognition() {
        if (!state.recognition) state.recognition = buildRecognition();
        if (!state.recognition) return;
        try { state.recognition.start(); } catch (_) {}
    }

    // ---------- utterance -> reply cycle ----------
    function commitUtterance() {
        const text = state.finalTranscript.trim();
        state.finalTranscript = '';

        if (!text) return;

        // Stop listening while we wait for the reply
        safeStopRecognition();

        state.waitingForReply = true;
        showIndicator('thinking');

        // Hook the next AI response to be spoken
        const ellen = window.ellen;
        const originalAdd = ellen.addMessage.bind(ellen);

        ellen.addMessage = function once(content, sender, isError) {
            originalAdd(content, sender, isError);

            if (sender === 'ai' && !isError) {
                ellen.addMessage = originalAdd;
                state.waitingForReply = false;

                speak(content, () => {
                    if (state.conversationMode) safeStartRecognition();
                });
            } else if (isError) {
                ellen.addMessage = originalAdd;
                state.waitingForReply = false;
                if (state.conversationMode) safeStartRecognition();
            }
        };

        // Trigger the actual send
        const input = document.getElementById('userInput');
        input.value = text;
        ellen.sendMessage();
    }

    // ---------- text to speech (improved) ----------
    function pickBestVoice() {
        const voices = synth.getVoices();
        if (!voices.length) return null;

        // Honor user preference first
        const savedName = localStorage.getItem('ellen_voice_name');
        if (savedName) {
            const v = voices.find(x => x.name === savedName);
            if (v) return v;
        }

        // Score each voice — higher is better
        function score(v) {
            let s = 0;
            if (/^en/i.test(v.lang))                    s += 10;
            if (/^en[-_]US/i.test(v.lang))              s += 3;
            if (/natural|neural/i.test(v.name))         s += 8;
            if (/premium|enhanced|siri/i.test(v.name))  s += 5;
            if (/aria|jenny|guy|ava|emma|andrew|brian/i.test(v.name)) s += 4;
            if (v.localService)                         s += 2;
            if (/google us english/i.test(v.name))      s += 3;
            if (/compact|espeak|festival/i.test(v.name)) s -= 5;
            return s;
        }

        return voices.slice().sort((a, b) => score(b) - score(a))[0] || null;
    }

    function cleanForSpeech(text) {
        return String(text)
            .replace(/```[\s\S]*?```/g, ' ... see code above ... ')
            .replace(/`([^`]+)`/g, ' $1 ')
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .replace(/https?:\/\/\S+/g, ' link ')
            .replace(/[*_#>~]+/g, '')
            .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
            .replace(/^[-\u2022]\s*/gm, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function chunkForSpeech(text, maxLen = 180) {
        const sentences = text.match(/[^.!?]+[.!?]*/g) || [text];
        const chunks = [];
        let buf = '';
        for (const s of sentences) {
            if ((buf + s).length > maxLen) {
                if (buf) chunks.push(buf.trim());
                buf = s;
            } else {
                buf += s;
            }
        }
        if (buf.trim()) chunks.push(buf.trim());
        return chunks;
    }

    function speak(text, onDone) {
        if (!synth) { onDone && onDone(); return; }

        const clean = cleanForSpeech(text).slice(0, 4000);
        if (!clean) { onDone && onDone(); return; }

        synth.cancel();
        state.speaking = true;
        if (state.conversationMode) showIndicator('speaking');

        const voice = pickBestVoice();
        const chunks = chunkForSpeech(clean);

        let index = 0;

        function speakNext() {
            if (index >= chunks.length) {
                state.speaking = false;
                onDone && onDone();
                return;
            }

            const utter = new SpeechSynthesisUtterance(chunks[index]);
            utter.lang = (voice && voice.lang) || navigator.language || 'en-US';
            if (voice) utter.voice = voice;

            utter.rate   = 0.97;
            utter.pitch  = 1.0;
            utter.volume = 1.0;

            utter.onend = () => {
                index++;
                setTimeout(speakNext, 120);
            };
            utter.onerror = () => {
                index++;
                setTimeout(speakNext, 120);
            };

            synth.speak(utter);
        }

        // Ensure voices are loaded before speaking (fixes "first reply is robotic")
        if (synth.getVoices().length === 0) {
            let started = false;
            const start = () => {
                if (started) return;
                started = true;
                synth.onvoiceschanged = null;
                speakNext();
            };
            synth.onvoiceschanged = start;
            setTimeout(start, 600);
        } else {
            speakNext();
        }
    }

    // ---------- public API ----------
    function startConversation() {
        if (!state.supported) {
            window.ellen?.showNotification?.(
                'Voice conversation needs Chrome or Edge (Web Speech API).',
                'warning'
            );
            return;
        }

        // Prime the voice list so the first reply is not robotic
        if (synth && synth.getVoices().length === 0) {
            synth.getVoices();
        }

        state.conversationMode = true;
        state.manualStop = false;
        state.finalTranscript = '';
        showIndicator('listening');
        syncButton();

        safeStartRecognition();
        window.ellen?.showNotification?.('Voice mode on. Just start talking.', 'info');
    }

    function stopConversation() {
        state.conversationMode = false;
        state.manualStop = true;
        state.finalTranscript = '';
        state.waitingForReply = false;

        if (state.silenceTimer) {
            clearTimeout(state.silenceTimer);
            state.silenceTimer = null;
        }
        safeStopRecognition();
        if (synth) synth.cancel();

        state.speaking = false;
        hideIndicator();
        syncButton();
    }

    function toggleConversation() {
        if (state.conversationMode) stopConversation();
        else startConversation();
    }

    // ---------- bootstrap ----------
    waitForEllen(function (ellen) {

        // Stop button inside the indicator
        document.body.addEventListener('click', (e) => {
            if (e.target.closest('#voiceStop')) {
                stopConversation();
            }
        });

        // Esc exits voice mode
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && state.conversationMode) stopConversation();
        });

        // Wire the waveform button inside the input box
        const btn = document.getElementById('voiceModeBtn');
        if (btn) {
            btn.addEventListener('click', toggleConversation);
        } else {
            console.warn('[voice.js] #voiceModeBtn not found — voice mode cannot be toggled from UI');
        }

        // Expose for debugging / external control
        window.ellenVoice = {
            start: startConversation,
            stop: stopConversation,
            toggle: toggleConversation,
            state
        };

        console.log('[voice.js] ready. Supported:', state.supported);
    });
})();