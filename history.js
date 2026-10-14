/* ============================================================
   history.js — Sidebar history, sidebar toggle, voice, badge
   ============================================================ */

(function () {
    'use strict';

    console.log('[history.js] loaded');

    const STORAGE_KEY = 'ellen_conversations';
    const ACTIVE_KEY  = 'ellen_active_conversation';

    // ---------- storage helpers ----------
    function loadConversations() {
        try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); }
        catch { return []; }
    }
    function saveConversations(list) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    }
    function currentActiveId() { return localStorage.getItem(ACTIVE_KEY); }
    function setActiveId(id) {
        if (id) localStorage.setItem(ACTIVE_KEY, id);
        else localStorage.removeItem(ACTIVE_KEY);
    }
    function newId() {
        return 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    }
    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, ch => ({
            '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
        }[ch]));
    }

    // ---------- wait for ellen ----------
    function waitForEllen(cb, tries = 0) {
        if (window.ellen && window.ellen.addMessage) {
            console.log('[history.js] ellen found, bootstrapping UI');
            return cb(window.ellen);
        }
        if (tries > 100) {
            console.error('[history.js] gave up waiting for window.ellen. ' +
                'Check that index.html sets "window.ellen = new EllenAI()" ' +
                'and that apps.js loads without errors.');
            return;
        }
        setTimeout(() => waitForEllen(cb, tries + 1), 30);
    }

    // ---------- sidebar ----------
    const SIDEBAR_COLLAPSED_KEY = 'ellen_sidebar_collapsed';

    function isDesktop() {
        return window.innerWidth > 900;
    }

    function applySidebarState() {
        const sidebar = document.getElementById('sidebar');
        if (!sidebar) return;

        if (isDesktop()) {
            // Desktop: use `.collapsed` to hide entirely
            const collapsed = localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
            sidebar.classList.toggle('collapsed', collapsed);
            sidebar.classList.remove('open');
        } else {
            // Mobile: start closed unless already opened this session
            sidebar.classList.remove('collapsed');
        }
    }

    function toggleSidebar() {
        const sidebar = document.getElementById('sidebar');
        const backdrop = document.getElementById('sidebarBackdrop');
        if (!sidebar) return;

        if (isDesktop()) {
            // Desktop: toggle collapsed
            const nowCollapsed = !sidebar.classList.contains('collapsed');
            sidebar.classList.toggle('collapsed', nowCollapsed);
            localStorage.setItem(SIDEBAR_COLLAPSED_KEY, nowCollapsed ? '1' : '0');
        } else {
            // Mobile: toggle open + backdrop
            const isOpen = sidebar.classList.toggle('open');
            backdrop?.classList.toggle('open', isOpen);
        }
    }

    function openSidebar() {
        const sidebar = document.getElementById('sidebar');
        const backdrop = document.getElementById('sidebarBackdrop');
        if (!sidebar) return;

        if (isDesktop()) {
            sidebar.classList.remove('collapsed');
            localStorage.setItem(SIDEBAR_COLLAPSED_KEY, '0');
        } else {
            sidebar.classList.add('open');
            backdrop?.classList.add('open');
        }
    }

    function closeSidebarMobile() {
        if (!isDesktop()) {
            document.getElementById('sidebar')?.classList.remove('open');
            document.getElementById('sidebarBackdrop')?.classList.remove('open');
        }
    }

    // Re-apply state on resize so desktop ↔ mobile switch stays sane
    window.addEventListener('resize', applySidebarState);

    function renderHistory() {
        const list = document.getElementById('historyList');
        if (!list) { console.warn('[history.js] #historyList not found'); return; }

        const conversations = loadConversations();
        const activeId = currentActiveId();

        if (!conversations.length) {
            list.innerHTML = '<div class="history-empty">No conversations yet</div>';
            return;
        }

        list.innerHTML = conversations
            .slice()
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .map(c => `
                <div class="history-item ${c.id === activeId ? 'active' : ''}" data-id="${c.id}">
                    <i class="fas fa-message"></i>
                    <span class="history-title">${escapeHtml(c.title || 'Untitled')}</span>
                    <button class="history-delete" data-delete="${c.id}" title="Delete">
                        <i class="fas fa-xmark"></i>
                    </button>
                </div>
            `).join('');
    }

    function updateChatTitle(title) {
        const el = document.getElementById('chatTitle');
        if (el) el.textContent = title || 'New conversation';
    }

    // ---------- persistence ----------
    function persistCurrentConversation() {
        const ellen = window.ellen;
        if (!ellen) return;
        if (!ellen.conversationHistory || ellen.conversationHistory.length === 0) return;

        let activeId = currentActiveId();
        const conversations = loadConversations();

        if (!activeId) {
            activeId = newId();
            setActiveId(activeId);
        }

        const firstUser = ellen.conversationHistory.find(m => m.role === 'user');
        const title = firstUser
            ? firstUser.content.slice(0, 40).replace(/\s+/g, ' ')
            : 'New conversation';

        const idx = conversations.findIndex(c => c.id === activeId);
        const entry = {
            id: activeId,
            title,
            updatedAt: Date.now(),
            messages: ellen.conversationHistory.slice()
        };

        if (idx >= 0) conversations[idx] = entry;
        else conversations.unshift(entry);

        saveConversations(conversations);
        renderHistory();
        updateChatTitle(title);
    }

    function loadConversation(id) {
        const ellen = window.ellen;
        if (!ellen) return;

        const conv = loadConversations().find(c => c.id === id);
        if (!conv) return;

        setActiveId(id);
        ellen.conversationHistory = conv.messages.slice();

        const chatContainer = document.getElementById('chatContainer');
        chatContainer.innerHTML = '';
        conv.messages.forEach(msg => {
            ellen.addMessage(msg.content, msg.role === 'user' ? 'user' : 'ai');
        });

        updateChatTitle(conv.title);
        renderHistory();
        closeSidebarMobile();
    }

    function startNewConversation() {
        const ellen = window.ellen;
        if (!ellen) return;

        setActiveId(null);
        ellen.conversationHistory = [];
        ellen.addWelcomeMessage();
        updateChatTitle('New conversation');
        renderHistory();
        closeSidebarMobile();
        document.getElementById('userInput')?.focus();
    }

    function deleteConversation(id) {
        saveConversations(loadConversations().filter(c => c.id !== id));
        if (currentActiveId() === id) startNewConversation();
        else renderHistory();
    }

    function clearAllHistory() {
        if (!confirm('Delete all saved conversations?')) return;
        localStorage.removeItem(STORAGE_KEY);
        setActiveId(null);
        renderHistory();
    }

    // ---------- voice ----------
    function setupVoice(ellen) {
        const micBtn = document.getElementById('micButton');

        // STT (one-off microphone input). TTS is handled by voice.js.
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

        if (!SR) {
            if (micBtn) {
                micBtn.addEventListener('click', () => {
                    ellen.showNotification(
                        'Voice input needs Chrome or Edge (Web Speech API).',
                        'warning'
                    );
                });
            }
            return;
        }

        const recognition = new SR();
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang = navigator.language || 'en-US';

        let recording = false;
        let baseText = '';

        recognition.onstart = () => {
            recording = true;
            micBtn.classList.add('recording');
            baseText = document.getElementById('userInput').value;
        };

        recognition.onresult = (e) => {
            let transcript = '';
            for (let i = e.resultIndex; i < e.results.length; i++) {
                transcript += e.results[i][0].transcript;
            }
            const input = document.getElementById('userInput');
            input.value = (baseText ? baseText + ' ' : '') + transcript;
            ellen.autoResizeTextarea(input);
        };

        recognition.onerror = (e) => {
            console.warn('[history.js] STT error:', e.error);
            recording = false;
            micBtn.classList.remove('recording');
            if (e.error === 'not-allowed') {
                ellen.showNotification('Microphone permission denied.', 'error');
            }
        };

        recognition.onend = () => {
            recording = false;
            micBtn.classList.remove('recording');
        };

        micBtn.addEventListener('click', () => {
            if (recording) {
                recognition.stop();
            } else {
                try { recognition.start(); }
                catch (err) { console.warn(err); }
            }
        });


    }

    function updateModelBadge() {
        const badge = document.getElementById('modelBadgeText');
        if (badge && window.ellen) badge.textContent = window.ellen.model || 'llama3.2';
    }

    // ---------- bootstrap ----------
    waitForEllen(function (ellen) {

        // Warn loudly about missing DOM nodes so we don't silently fail
        ['sidebar','sidebarToggle','sidebarClose','sidebarBackdrop',
         'newChatBtn','historyList','clearHistory','settingsBtnSidebar',
         'micButton','chatTitle','modelBadgeText','voiceModeBtn'
        ].forEach(id => {
            if (!document.getElementById(id)) {
                console.warn('[history.js] missing #' + id + ' in DOM');
            }
        });

        // Sidebar
        document.getElementById('sidebarToggle')?.addEventListener('click', toggleSidebar);
        document.getElementById('sidebarClose')?.addEventListener('click', closeSidebarMobile);
        document.getElementById('sidebarBackdrop')?.addEventListener('click', closeSidebarMobile);

        // Apply saved state on load
        applySidebarState();
        document.getElementById('newChatBtn')?.addEventListener('click', startNewConversation);
        document.getElementById('clearHistory')?.addEventListener('click', clearAllHistory);
        document.getElementById('settingsBtnSidebar')?.addEventListener('click', () => ellen.openSettings());

        // History click delegation
        document.getElementById('historyList')?.addEventListener('click', (e) => {
            const delBtn = e.target.closest('[data-delete]');
            if (delBtn) {
                e.stopPropagation();
                deleteConversation(delBtn.dataset.delete);
                return;
            }
            const item = e.target.closest('.history-item');
            if (item) loadConversation(item.dataset.id);
        });

        // Persist after each real message
        const origAdd = ellen.addMessage.bind(ellen);
        ellen.addMessage = function (content, sender, isError) {
            origAdd(content, sender, isError);
            if (!isError) persistCurrentConversation();
        };

        // Reset active id when user clears the chat
        const origClear = ellen.clearChat.bind(ellen);
        ellen.clearChat = function () {
            origClear();
            setActiveId(null);
            updateChatTitle('New conversation');
            renderHistory();
        };

        // Voice
        setupVoice(ellen);

        // Model badge
        updateModelBadge();

        // First render
        renderHistory();
        if (!currentActiveId()) updateChatTitle('New conversation');

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') closeSidebarMobile();
        });

        console.log('[history.js] ready. Conversations in storage:',
            loadConversations().length);
    });
})();