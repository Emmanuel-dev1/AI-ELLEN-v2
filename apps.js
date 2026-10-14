// ============================================================
// Ellen AI Assistant — apps.js
// Provider: Ollama (local, http://localhost:11434)
// ============================================================

class EllenAI {
    constructor() {
        this.apiProvider = 'ollama';
        this.model = 'llama3.2:3b';                     // matches `ollama list`
        this.ollamaUrl = 'http://localhost:11434';      // change if Ollama runs elsewhere
        this.conversationHistory = [];
        this.isTyping = false;
        this.maxTokens = 1000;                          // mapped to num_predict
        this.temperature = 0.7;

        // Ollama-only configuration
        this.providers = {
            ollama: {
                name: 'Ollama (Local)',
                baseUrl: this.ollamaUrl + '/api/chat',
                models: [
                    { id: 'llama3.2:3b', name: 'Llama 3.2 (3B)' },
                    { id: 'llama3.2:1b', name: 'Llama 3.2 (1B)' }
                ]
            }
        };

        this.init();
    }

    init() {
        this.setupEventListeners();
        this.loadSettings();
        this.setupTheme();
        this.addWelcomeMessage();
    }

    getModelOptions() {
        const provider = this.providers[this.apiProvider];
        if (!provider) return '';
        return provider.models.map(model =>
            `<option value="${model.id}" ${this.model === model.id ? 'selected' : ''}>${model.name}</option>`
        ).join('');
    }

    setupEventListeners() {
        const sendButton = document.getElementById('sendButton');
        const userInput = document.getElementById('userInput');
        const clearChat = document.getElementById('clearChat');
        const exportChat = document.getElementById('exportChat');
        const settingsBtn = document.getElementById('settingsBtn');
        const fabButton = document.getElementById('fabButton');

        // Send message events
        sendButton.addEventListener('click', () => this.sendMessage());

        userInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                if (e.shiftKey) {
                    return;
                } else {
                    e.preventDefault();
                    this.sendMessage();
                }
            }
        });

        // Header button events
        clearChat.addEventListener('click', () => this.clearChat());
        exportChat.addEventListener('click', () => this.exportChat());
        settingsBtn.addEventListener('click', () => this.openSettings());
        fabButton.addEventListener('click', () => this.toggleFAB());

        // Quick actions
        document.querySelectorAll('.quick-action').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const action = e.currentTarget.dataset.action;
                this.handleQuickAction(action);
            });
        });

        // FAB menu items
        document.querySelectorAll('.fab-item').forEach(item => {
            item.addEventListener('click', (e) => {
                const action = e.currentTarget.dataset.action;
                this.handleFABAction(action);
            });
        });

        // Auto-resize textarea
        userInput.addEventListener('input', () => {
            this.autoResizeTextarea(userInput);
        });

        // Close FAB menu when clicking outside
        document.addEventListener('click', (e) => {
            if (!fabButton.contains(e.target)) {
                fabButton.classList.remove('active');
            }
        });

        // Handle paste events for code
        userInput.addEventListener('paste', (e) => {
            setTimeout(() => this.autoResizeTextarea(userInput), 0);
        });
    }

    autoResizeTextarea(textarea) {
        textarea.style.height = 'auto';
        textarea.style.height = Math.min(textarea.scrollHeight, 150) + 'px';
    }

    async sendMessage() {
        const userInput = document.getElementById('userInput');
        const message = userInput.value.trim();

        if (!message || this.isTyping) return;

        const sendButton = document.getElementById('sendButton');
        sendButton.disabled = true;

        try {
            this.addMessage(message, 'user');
            userInput.value = '';
            userInput.style.height = 'auto';

            this.showTypingIndicator();

            const response = await this.getAIResponse(message);
            this.hideTypingIndicator();
            this.addMessage(response, 'ai');

        } catch (error) {
            this.hideTypingIndicator();
            this.handleError(error);
        } finally {
            sendButton.disabled = false;
            userInput.focus();
        }
    }

    async getAIResponse(message) {
        // Add to conversation history
        this.conversationHistory.push({ role: 'user', content: message });

        // Keep conversation history manageable (last 20 messages)
        if (this.conversationHistory.length > 20) {
            this.conversationHistory = this.conversationHistory.slice(-20);
        }

        const provider = this.providers[this.apiProvider];

        const requestBody = {
            model: this.model,
            messages: [
                {
                    role: 'system',
                    content: 'You are Ellen, a helpful AI coding assistant. You help with programming, debugging, code review, and technical questions. Provide clear, concise, and practical answers.'
                },
                ...this.conversationHistory
            ],
            stream: false,
            options: {
                temperature: this.temperature,
                num_predict: this.maxTokens
            }
        };

        let response;
        try {
            response = await fetch(provider.baseUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(requestBody)
            });
        } catch (networkErr) {
            throw new Error('Cannot reach Ollama at ' + this.ollamaUrl +
                '. Is `ollama serve` running? (For browser access, set OLLAMA_ORIGINS=*)');
        }

        if (!response.ok) {
            const errorText = await response.text().catch(() => '');
            throw new Error(`Ollama API Error ${response.status}: ${errorText || response.statusText}`);
        }

        const data = await response.json();

        const aiResponse =
            (data.message && data.message.content) ||
            (data.response) ||
            '';

        if (!aiResponse) {
            throw new Error('Invalid response format from Ollama');
        }

        this.conversationHistory.push({ role: 'assistant', content: aiResponse });

        return aiResponse;
    }

    addMessage(content, sender, isError = false) {
        const chatContainer = document.getElementById('chatContainer');
        const welcomeMessage = chatContainer.querySelector('.welcome-message');

        if (welcomeMessage) {
            welcomeMessage.remove();
        }

        const messageDiv = document.createElement('div');
        messageDiv.className = `message ${sender}-message`;

        const messageContent = document.createElement('div');
        messageContent.className = 'message-content';

        if (isError) {
            messageContent.classList.add('error');
        }

        const messageText = document.createElement('div');
        messageText.className = 'message-text';
        messageText.innerHTML = this.formatMessage(content);

        messageContent.appendChild(messageText);

        // Add copy button for AI messages with code
        if (sender === 'ai' && (content.includes('```') || content.includes('`'))) {
            const copyButton = document.createElement('button');
            copyButton.className = 'copy-button';
            copyButton.innerHTML = '<i class="fas fa-copy"></i> Copy';
            copyButton.addEventListener('click', () => this.copyToClipboard(content));
            messageContent.appendChild(copyButton);
        }

        messageDiv.appendChild(messageContent);
        chatContainer.appendChild(messageDiv);

        this.scrollToBottom();
    }

    formatMessage(content) {
        content = content.replace(/&/g, '&amp;')
                        .replace(/</g, '&lt;')
                        .replace(/>/g, '&gt;');

        content = content.replace(/```(\w+)?\n?([\s\S]*?)```/g, (match, lang, code) => {
            const language = lang || 'text';
            return `<pre><code class="language-${language}">${code.trim()}</code></pre>`;
        });

        content = content.replace(/`([^`]+)`/g, '<code>$1</code>');
        content = content.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
        content = content.replace(/\*(.*?)\*/g, '<em>$1</em>');
        content = content.replace(/\n/g, '<br>');

        return content;
    }

    scrollToBottom() {
        const chatContainer = document.getElementById('chatContainer');
        chatContainer.scrollTo({
            top: chatContainer.scrollHeight,
            behavior: 'smooth'
        });
    }

    showTypingIndicator() {
        this.isTyping = true;
        const chatContainer = document.getElementById('chatContainer');

        const existingIndicator = document.getElementById('typingIndicator');
        if (existingIndicator) {
            existingIndicator.remove();
        }

        const typingDiv = document.createElement('div');
        typingDiv.className = 'typing-indicator';
        typingDiv.id = 'typingIndicator';
        typingDiv.innerHTML = `
            <i class="fas fa-robot"></i>
            <span>Ellen is thinking</span>
            <div class="typing-dots">
                <div class="typing-dot"></div>
                <div class="typing-dot"></div>
                <div class="typing-dot"></div>
            </div>
        `;

        chatContainer.appendChild(typingDiv);
        this.scrollToBottom();
    }

    hideTypingIndicator() {
        this.isTyping = false;
        const typingIndicator = document.getElementById('typingIndicator');
        if (typingIndicator) {
            typingIndicator.remove();
        }
    }

    async copyToClipboard(text) {
        try {
            const cleanText = text.replace(/<[^>]*>/g, '')
                                 .replace(/&lt;/g, '<')
                                 .replace(/&gt;/g, '>')
                                 .replace(/&amp;/g, '&');

            await navigator.clipboard.writeText(cleanText);
            this.showNotification('Content copied to clipboard!', 'success');
        } catch (error) {
            console.error('Failed to copy to clipboard:', error);
            this.showNotification('Failed to copy to clipboard', 'error');
        }
    }

    clearChat() {
        const chatContainer = document.getElementById('chatContainer');
        this.conversationHistory = [];
        this.addWelcomeMessage();
        this.showNotification('Chat cleared', 'info');
    }

    addWelcomeMessage() {
        const chatContainer = document.getElementById('chatContainer');
        chatContainer.innerHTML = `
            <div class="welcome-message">
                <div class="welcome-content">
                    <i class="fas fa-robot"></i>
                    <h2>Welcome to Ellen AI Assistant!</h2>
                    <p>I'm here to help you with coding, debugging, and development tasks.</p>
                    <div class="welcome-features">
                        <div class="feature">
                            <i class="fas fa-code"></i>
                            <span>Code Analysis</span>
                        </div>
                        <div class="feature">
                            <i class="fas fa-bug"></i>
                            <span>Debugging Help</span>
                        </div>
                        <div class="feature">
                            <i class="fas fa-lightbulb"></i>
                            <span>Smart Suggestions</span>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    exportChat() {
        const messages = document.querySelectorAll('.message');
        if (messages.length === 0) {
            this.showNotification('No messages to export', 'warning');
            return;
        }

        let chatText = `Ellen AI Chat Export\n`;
        chatText += `Generated on: ${new Date().toLocaleString()}\n`;
        chatText += `${'='.repeat(50)}\n\n`;

        messages.forEach(message => {
            const sender = message.classList.contains('user-message') ? 'You' : 'Ellen';
            const content = message.querySelector('.message-text').textContent;
            chatText += `${sender}:\n${content}\n\n${'-'.repeat(30)}\n\n`;
        });

        const blob = new Blob([chatText], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ellen-chat-${new Date().toISOString().split('T')[0]}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        this.showNotification('Chat exported successfully!', 'success');
    }

    openSettings() {
        if (document.getElementById('settingsPanel')) return;

        const settingsPanel = document.createElement('div');
        settingsPanel.id = 'settingsPanel';
        settingsPanel.className = 'settings-panel';
        settingsPanel.innerHTML = `
            <div class="settings-header">
                <h3><i class="fas fa-cog"></i> Settings</h3>
                <button class="close-settings">
                    <i class="fas fa-times"></i>
                </button>
            </div>
            <div class="settings-content">
                <div class="setting-group">
                    <label for="ollamaUrl">
                        <i class="fas fa-server"></i> Ollama URL:
                    </label>
                    <input type="text" id="ollamaUrl" placeholder="http://localhost:11434" value="${this.ollamaUrl}">
                    <small>Default: http://localhost:11434 — change if Ollama runs on another host/port.</small>
                </div>

                <div class="setting-group">
                    <label for="modelSelect">
                        <i class="fas fa-brain"></i> Model:
                    </label>
                    <select id="modelSelect">
                        ${this.getModelOptions()}
                    </select>
                    <small>Only models already pulled into Ollama will work. Run <code>ollama list</code> to check.</small>
                </div>

                <div class="setting-group">
                    <label for="temperature">
                        <i class="fas fa-thermometer-half"></i> Temperature: <span id="tempValue">${this.temperature}</span>
                    </label>
                    <input type="range" id="temperature" min="0" max="2" step="0.1" value="${this.temperature}">
                    <small>Lower = more focused, Higher = more creative</small>
                </div>

                <div class="setting-group">
                    <label for="maxTokens">
                        <i class="fas fa-text-width"></i> Max Tokens: <span id="tokenValue">${this.maxTokens}</span>
                    </label>
                    <input type="range" id="maxTokens" min="100" max="8000" step="100" value="${this.maxTokens}">
                    <small>Maximum length of AI responses (num_predict)</small>
                </div>

                <div class="setting-group">
                    <label for="themeSelect">
                        <i class="fas fa-palette"></i> Theme:
                    </label>
                    <select id="themeSelect">
                        <option value="dark">Dark</option>
                        <option value="light">Light</option>
                        <option value="auto">Auto (System)</option>
                    </select>
                </div>

                <div class="settings-actions">
                    <button class="settings-btn primary" id="saveSettings">
                        <i class="fas fa-save"></i> Save Settings
                    </button>
                    <button class="settings-btn" id="resetSettings">
                        <i class="fas fa-undo"></i> Reset to Default
                    </button>
                    <button class="settings-btn" id="testConnection">
                        <i class="fas fa-plug"></i> Test Ollama Connection
                    </button>
                </div>
            </div>
        `;

        document.body.appendChild(settingsPanel);

        setTimeout(() => settingsPanel.classList.add('open'), 10);

        const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
        document.getElementById('themeSelect').value = currentTheme;

        const maxTokensInput = document.getElementById('maxTokens');
        const tempInput = document.getElementById('temperature');

        maxTokensInput.addEventListener('input', (e) => {
            document.getElementById('tokenValue').textContent = e.target.value;
        });

        tempInput.addEventListener('input', (e) => {
            document.getElementById('tempValue').textContent = e.target.value;
        });

        settingsPanel.querySelector('.close-settings').addEventListener('click', () => {
            this.closeSettings();
        });

        settingsPanel.querySelector('#saveSettings').addEventListener('click', () => {
            this.saveSettings();
        });

        settingsPanel.querySelector('#resetSettings').addEventListener('click', () => {
            this.resetSettings();
        });

        settingsPanel.querySelector('#testConnection').addEventListener('click', () => {
            this.testApiConnection();
        });

        settingsPanel.addEventListener('click', (e) => {
            if (e.target === settingsPanel) {
                this.closeSettings();
            }
        });

        const escapeHandler = (e) => {
            if (e.key === 'Escape') {
                this.closeSettings();
                document.removeEventListener('keydown', escapeHandler);
            }
        };
        document.addEventListener('keydown', escapeHandler);
    }

    closeSettings() {
        const settingsPanel = document.getElementById('settingsPanel');
        if (settingsPanel) {
            settingsPanel.classList.remove('open');
            setTimeout(() => settingsPanel.remove(), 300);
        }
    }

    async saveSettings() {
        const ollamaUrl = document.getElementById('ollamaUrl').value.trim() || 'http://localhost:11434';
        const apiProvider = 'ollama';
        const model = document.getElementById('modelSelect').value;
        const maxTokens = parseInt(document.getElementById('maxTokens').value);
        const temperature = parseFloat(document.getElementById('temperature').value);
        const theme = document.getElementById('themeSelect').value;

        this.ollamaUrl = ollamaUrl;
        this.providers.ollama.baseUrl = ollamaUrl.replace(/\/+$/, '') + '/api/chat';
        this.apiProvider = apiProvider;
        this.model = model;
        this.maxTokens = maxTokens;
        this.temperature = temperature;

        const settings = {
            ollamaUrl,
            apiProvider,
            model,
            maxTokens,
            temperature,
            theme
        };

        localStorage.setItem('ellen_settings', JSON.stringify(settings));

        this.applyTheme(theme);
        this.showNotification('Settings saved successfully!', 'success');
        this.closeSettings();
    }

    resetSettings() {
        if (confirm('Are you sure you want to reset all settings to default?')) {
            localStorage.removeItem('ellen_settings');
            this.apiProvider = 'ollama';
            this.model = 'llama3.2:3b';
            this.ollamaUrl = 'http://localhost:11434';
            this.providers.ollama.baseUrl = this.ollamaUrl + '/api/chat';
            this.maxTokens = 1000;
            this.temperature = 0.7;
            this.applyTheme('dark');
            this.showNotification('Settings reset to default!', 'info');
            this.closeSettings();
        }
    }

    async testApiConnection() {
        const testButton = document.getElementById('testConnection');
        const originalText = testButton.innerHTML;
        testButton.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Testing...';
        testButton.disabled = true;

        const base = (document.getElementById('ollamaUrl')?.value.trim() || this.ollamaUrl)
                        .replace(/\/+$/, '');

        try {
            const response = await fetch(base + '/api/tags', { method: 'GET' });

            if (!response.ok) {
                this.showNotification(`Ollama responded with ${response.status}`, 'error');
                return;
            }

            const data = await response.json();
            const models = data.models || [];
            const names = models.map(m => m.name).join(', ');
            const hasModel = models.some(m =>
                m.name === this.model || m.name.startsWith(this.model + ':')
            );

            if (hasModel) {
                this.showNotification(`Connected. Model "${this.model}" is available.`, 'success');
            } else {
                this.showNotification(
                    `Connected, but "${this.model}" not found. Installed: ${names || '(none)'}`,
                    'warning'
                );
            }
        } catch (error) {
            this.showNotification(
                `Cannot reach Ollama at ${base}. Run "ollama serve" and set OLLAMA_ORIGINS=* for browser access.`,
                'error'
            );
        } finally {
            testButton.innerHTML = originalText;
            testButton.disabled = false;
        }
    }

    loadSettings() {
        const saved = localStorage.getItem('ellen_settings');
        if (saved) {
            try {
                const settings = JSON.parse(saved);
                this.ollamaUrl = settings.ollamaUrl || 'http://localhost:11434';
                this.apiProvider = 'ollama';
                this.model = settings.model || this.providers.ollama.models[0].id;
                this.maxTokens = settings.maxTokens || 1000;
                this.temperature = settings.temperature || 0.7;

                this.providers.ollama.baseUrl = this.ollamaUrl.replace(/\/+$/, '') + '/api/chat';

                this.applyTheme(settings.theme || 'dark');
            } catch (error) {
                console.error('Error loading settings:', error);
                this.showNotification('Error loading saved settings', 'error');
            }
        }
    }

    setupTheme() {
        const saved = localStorage.getItem('ellen_settings');
        let theme = 'dark';

        if (saved) {
            try {
                const settings = JSON.parse(saved);
                theme = settings.theme || 'dark';
            } catch (error) {
                console.error('Error parsing saved theme:', error);
            }
        } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
            theme = 'light';
        }

        this.applyTheme(theme);

        if (window.matchMedia) {
            window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
                const saved = localStorage.getItem('ellen_settings');
                if (saved) {
                    const settings = JSON.parse(saved);
                    if (settings.theme === 'auto') {
                        this.applyTheme('auto');
                    }
                }
            });
        }
    }

    applyTheme(theme) {
        if (theme === 'auto') {
            const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
            theme = prefersDark ? 'dark' : 'light';
        }

        document.documentElement.setAttribute('data-theme', theme);
    }

    toggleFAB() {
        const fabButton = document.getElementById('fabButton');
        fabButton.classList.toggle('active');
    }

    handleQuickAction(action) {
        const userInput = document.getElementById('userInput');

        const prompts = {
            'explain-code': 'Please explain this code and how it works:\n\n```\n// Paste your code here\n```',
            'review-code': 'Please review this code and suggest improvements:\n\n```\n// Paste your code here\n```',
            'generate-tests': 'Please generate unit tests for this code:\n\n```\n// Paste your code here\n```',
            'debug-code': 'Help me debug this code. What might be wrong?\n\n```\n// Paste your code here\n```'
        };

        userInput.value = prompts[action];
        userInput.focus();
        this.autoResizeTextarea(userInput);

        const cursorPos = userInput.value.indexOf('// Paste your code here');
        if (cursorPos !== -1) {
            userInput.setSelectionRange(cursorPos, cursorPos + 23);
        }
    }

    handleFABAction(action) {
        this.toggleFAB();

        switch (action) {
            case 'upload-file':
                this.uploadFile();
                break;
            case 'new-chat':
                this.clearChat();
                break;
            case 'settings':
                this.openSettings();
                break;
        }
    }

    uploadFile() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.txt,.js,.py,.html,.css,.json,.md,.jsx,.ts,.tsx,.php,.java,.cpp,.c,.cs,.rb,.go,.rs,.swift,.kt';
        input.multiple = false;

        input.onchange = (e) => {
            const file = e.target.files[0];
            if (file) {
                if (file.size > 1024 * 1024) {
                    this.showNotification('File too large. Maximum size is 1MB.', 'error');
                    return;
                }

                const reader = new FileReader();
                reader.onload = (e) => {
                    const content = e.target.result;
                    const userInput = document.getElementById('userInput');
                    const fileExtension = file.name.split('.').pop().toLowerCase();

                    userInput.value = `Please analyze this ${file.name} file:\n\n\`\`\`${fileExtension}\n${content}\n\`\`\``;
                    this.autoResizeTextarea(userInput);
                    userInput.focus();
                };

                reader.onerror = () => {
                    this.showNotification('Error reading file', 'error');
                };

                reader.readAsText(file);
            }
        };

        input.click();
    }

    handleError(error) {
        console.error('Ellen AI Error:', error);

        let errorMessage = 'An unexpected error occurred. Please try again.';

        if (error.message.includes('Cannot reach Ollama')) {
            errorMessage = error.message;
        } else if (error.message.includes('model') && error.message.includes('not found')) {
            errorMessage = `Model "${this.model}" not found in Ollama. Run: ollama pull ${this.model}`;
        } else if (error.message.includes('fetch') || error.message.includes('NetworkError')) {
            errorMessage = 'Network error. Is Ollama running? (ollama serve)';
        } else if (error.message) {
            errorMessage = error.message;
        }

        this.addMessage(errorMessage, 'ai', true);
        this.showNotification(errorMessage, 'error');
    }

    showNotification(message, type = 'info') {
        const existingNotifications = document.querySelectorAll(`.notification.${type}`);
        existingNotifications.forEach(notification => notification.remove());

        const notification = document.createElement('div');
        notification.className = `notification ${type}`;
        notification.innerHTML = `
            <div class="notification-content">
                <i class="fas fa-${this.getNotificationIcon(type)}"></i>
                <span>${message}</span>
            </div>
            <button class="close-notification">
                <i class="fas fa-times"></i>
            </button>
        `;

        document.body.appendChild(notification);

        const autoRemoveTimer = setTimeout(() => {
            if (notification.parentNode) {
                notification.classList.add('fade-out');
                setTimeout(() => notification.remove(), 300);
            }
        }, 5000);

        notification.querySelector('.close-notification').addEventListener('click', () => {
            clearTimeout(autoRemoveTimer);
            notification.classList.add('fade-out');
            setTimeout(() => notification.remove(), 300);
        });
    }

    getNotificationIcon(type) {
        const icons = {
            success: 'check-circle',
            error: 'exclamation-circle',
            warning: 'exclamation-triangle',
            info: 'info-circle'
        };
        return icons[type] || 'info-circle';
    }
}

// ============================================================
// Enhanced notification styles
// ============================================================
const notificationStyles = `
.notification {
    position: fixed;
    top: 20px;
    right: 20px;
    background: var(--surface-color);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 1rem;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
    z-index: 3000;
    min-width: 300px;
    max-width: 400px;
    animation: slideIn 0.3s ease;
    transition: opacity 0.3s ease, transform 0.3s ease;
}

.notification.fade-out {
    opacity: 0;
    transform: translateX(100%);
}

@keyframes slideIn {
    from {
        transform: translateX(100%);
        opacity: 0;
    }
    to {
        transform: translateX(0);
        opacity: 1;
    }
}

.notification.success { border-left: 4px solid var(--success-color); }
.notification.error { border-left: 4px solid var(--error-color); }
.notification.warning { border-left: 4px solid var(--warning-color); }
.notification.info { border-left: 4px solid var(--info-color); }

.notification-content {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    padding-right: 2rem;
}

.notification-content span {
    flex: 1;
    line-height: 1.4;
    word-wrap: break-word;
}

.notification.success i { color: var(--success-color); }
.notification.error i { color: var(--error-color); }
.notification.warning i { color: var(--warning-color); }
.notification.info i { color: var(--info-color); }

.close-notification {
    position: absolute;
    top: 0.5rem;
    right: 0.5rem;
    background: none;
    border: none;
    cursor: pointer;
    opacity: 0.5;
    transition: opacity 0.2s ease;
    color: var(--text-color);
    width: 20px;
    height: 20px;
    display: flex;
    align-items: center;
    justify-content: center;
}

.close-notification:hover {
    opacity: 1;
}

.settings-content small {
    display: block;
    color: var(--text-secondary);
    font-size: 0.8rem;
    margin-top: 0.25rem;
}

.settings-actions {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-top: 2rem;
}

.settings-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    font-weight: 500;
}

.setting-group label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
}

.setting-group input[type="range"] {
    margin: 0.5rem 0;
}

.message-content.error {
    background: rgba(220, 53, 69, 0.1) !important;
    border: 1px solid var(--error-color) !important;
    color: var(--error-color) !important;
}

#sendButton:disabled {
    opacity: 0.6;
    cursor: not-allowed;
}

.message-text pre {
    position: relative;
    max-height: 400px;
    overflow-y: auto;
}

.message-text pre::-webkit-scrollbar {
    width: 6px;
    height: 6px;
}

.message-text pre::-webkit-scrollbar-track {
    background: var(--background-color);
}

.message-text pre::-webkit-scrollbar-thumb {
    background: var(--border-color);
    border-radius: 3px;
}

@media (max-width: 768px) {
    .notification {
        top: 10px;
        right: 10px;
        left: 10px;
        min-width: auto;
        max-width: none;
    }
}
`;

const styleSheet = document.createElement('style');
styleSheet.textContent = notificationStyles;
document.head.appendChild(styleSheet);

// ============================================================
// Initialize the application
// ============================================================

// Service Worker registration for offline support (optional)
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js')
            .then(registration => {
                console.log('SW registered: ', registration);
            })
            .catch(registrationError => {
                console.log('SW registration failed: ', registrationError);
            });
    });
}