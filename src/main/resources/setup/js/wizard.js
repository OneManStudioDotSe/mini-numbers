/**
 * Mini Numbers first-run setup: a welcome, then one screen that creates the owner's account.
 * Storage, privacy and server options keep their defaults behind "Advanced settings".
 */

const SetupWizard = {
    particles: [],
    ctx: null,
    canvas: null,
    // Set from the --canvas-dot and --canvas-line tokens in updateAnimationColors()
    dotColor: '',
    lineColor: '',

    init() {
        this.updateAnimationColors();
        this.setupEventListeners();
        this.generateSalt();
        this.checkSetupStatus();
        this.updateDatabaseFields();
        this.applyPlainHttpDefault();
        this.initBackgroundAnimation();
    },

    updateAnimationColors() {
        const style = getComputedStyle(document.documentElement);
        this.dotColor = style.getPropertyValue('--canvas-dot').trim();
        this.lineColor = style.getPropertyValue('--canvas-line').trim();
    },

    setupEventListeners() {
        document.getElementById('setup-form').addEventListener('submit', (e) => {
            e.preventDefault();
            this.submitConfiguration();
        });

        document.getElementById('btn-get-started').addEventListener('click', () => this.showAccountStep());

        document.querySelectorAll('.toggle-password').forEach(btn => {
            btn.addEventListener('click', () => {
                const input = document.getElementById(btn.dataset.target);
                this.setPasswordVisible(input, btn, input.type === 'password');
            });
        });

        document.getElementById('btn-generate-password').addEventListener('click', () => this.useGeneratedPassword());
        document.getElementById('btn-copy-password').addEventListener('click', (e) =>
            this.copyText(document.getElementById('admin-password').value, e.currentTarget));
        document.getElementById('btn-copy-command').addEventListener('click', (e) =>
            this.copyText(document.getElementById('restart-command').textContent, e.currentTarget));
        document.getElementById('btn-regenerate-salt').addEventListener('click', () => this.generateSalt());

        document.querySelectorAll('input[name="dbType"]').forEach(radio => {
            radio.addEventListener('change', () => this.updateDatabaseFields());
        });

        // Clear a field's error as soon as it is edited
        document.querySelectorAll('input').forEach(input => {
            input.addEventListener('input', () => {
                input.classList.remove('invalid');
                const errorElement = document.getElementById(`error-${input.name}`);
                if (errorElement) errorElement.textContent = '';
            });
        });

        // A typed password replaces a generated one, so the "save it now" note no longer applies
        document.getElementById('admin-password').addEventListener('input', () => {
            document.getElementById('generated-password-note').hidden = true;
        });
    },

    /** Shows one of the screens: 'welcome', 'account' or 'closed'. */
    showStep(name) {
        document.querySelectorAll('.wizard-step').forEach(step => step.classList.toggle('active', step.id === `step-${name}`));
        document.getElementById('btn-get-started').hidden = name !== 'welcome';
        document.getElementById('btn-submit').hidden = name !== 'account';
        window.scrollTo(0, 0);
    },

    showAccountStep() {
        this.showStep('account');
        document.getElementById('admin-username').focus();
    },

    /**
     * Development mode only drops the Secure cookie flag and HSTS. Over plain HTTP the owner could not sign in
     * without it, so it starts switched on there and the page says so; over HTTPS it stays off.
     */
    applyPlainHttpDefault() {
        const plainHttp = location.protocol === 'http:';
        document.querySelector('input[name="isDevelopment"]').checked = plainHttp;
        document.getElementById('http-note').hidden = !plainHttp;
    },

    initBackgroundAnimation() {
        this.canvas = document.getElementById('bg-canvas');
        if (!this.canvas) return;
        this.ctx = this.canvas.getContext('2d');

        const resize = () => {
            this.canvas.width = window.innerWidth;
            this.canvas.height = window.innerHeight;
        };

        window.addEventListener('resize', resize);
        resize();

        const self = this;
        const CHARS = ['0','1','2','3','4','5','6','7','8','9'];

        class Particle {
            constructor() { this.reset(); }
            reset() {
                this.x = Math.random() * self.canvas.width;
                this.y = Math.random() * self.canvas.height;
                this.vx = (Math.random() - 0.5) * 0.4;
                this.vy = (Math.random() - 0.5) * 0.4;
                this.char = CHARS[Math.floor(Math.random() * CHARS.length)];
            }
            update() {
                this.x += this.vx;
                this.y += this.vy;
                if (this.x < 0 || this.x > self.canvas.width) this.vx *= -1;
                if (this.y < 0 || this.y > self.canvas.height) this.vy *= -1;
            }
            draw() {
                self.ctx.font = '11px monospace';
                self.ctx.fillStyle = self.dotColor;
                self.ctx.fillText(this.char, this.x, this.y);
            }
        }

        for (let i = 0; i < 80; i++) this.particles.push(new Particle());

        const animate = () => {
            this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

            this.ctx.strokeStyle = this.lineColor;
            this.ctx.lineWidth = 0.8;

            for (let i = 0; i < this.particles.length; i++) {
                for (let j = i + 1; j < this.particles.length; j++) {
                    const dx = this.particles[i].x - this.particles[j].x;
                    const dy = this.particles[i].y - this.particles[j].y;
                    const dist = Math.sqrt(dx * dx + dy * dy);
                    if (dist < 140) {
                        this.ctx.beginPath();
                        this.ctx.moveTo(this.particles[i].x, this.particles[i].y);
                        this.ctx.lineTo(this.particles[j].x, this.particles[j].y);
                        this.ctx.stroke();
                    }
                }
            }

            this.particles.forEach(p => { p.update(); p.draw(); });
            requestAnimationFrame(animate);
        };
        animate();
    },

    async checkSetupStatus() {
        try {
            const response = await fetch('/setup/api/status');
            const data = await response.json();
            if (!data.setupNeeded) window.location.href = '/login';
            else if (!data.setupOpen) this.showStep('closed');
            if (data.storageSetByEnvironment) this.showFixedStorage(data.storageSetByEnvironment);
        } catch (e) {}
    },

    // The server's environment sets the storage (DB_TYPE, as Docker Compose does) and wins over this page: say so
    // in place of a choice that would be ignored
    showFixedStorage(type) {
        const note = document.getElementById('storage-fixed-note');
        note.textContent = `This server's settings fix the storage to ${type === 'POSTGRESQL' ? 'PostgreSQL' : 'SQLite'} `
            + '(DB_TYPE, as Docker Compose sets it), so there is nothing to choose here.';
        note.hidden = false;
        document.getElementById('storage-cards').hidden = true;
        document.getElementById('sqlite-fields').style.display = 'none';
        document.getElementById('postgresql-fields').style.display = 'none';
    },

    async generateSalt() {
        try {
            const response = await fetch('/setup/api/generate-salt');
            const data = await response.json();
            document.getElementById('server-salt').value = data.salt;
        } catch (e) { this.showError('Failed to generate salt.'); }
    },

    updateDatabaseFields() {
        const dbType = document.querySelector('input[name="dbType"]:checked').value;
        document.getElementById('sqlite-fields').style.display = dbType === 'SQLITE' ? 'block' : 'none';
        document.getElementById('postgresql-fields').style.display = dbType === 'POSTGRESQL' ? 'block' : 'none';
    },

    setPasswordVisible(input, button, visible) {
        input.type = visible ? 'text' : 'password';
        button.textContent = visible ? 'Hide' : 'Show';
    },

    /** Fills in a strong password and shows it, so no install ever starts with a known one. */
    useGeneratedPassword() {
        const input = document.getElementById('admin-password');
        input.value = this.generatePassword();
        input.classList.remove('invalid');
        document.getElementById('error-adminPassword').textContent = '';
        this.setPasswordVisible(input, document.querySelector('.toggle-password[data-target="admin-password"]'), true);
        document.getElementById('generated-password-note').hidden = false;
    },

    /** The same rules the server applies, checked here first so the answer is immediate. */
    validate() {
        document.querySelectorAll('.error-message').forEach(el => el.textContent = '');
        const username = document.getElementById('admin-username').value.trim();
        const password = document.getElementById('admin-password').value;
        let valid = true;
        if (!username) { this.showFieldError('adminUsername', 'Choose a username'); valid = false; }
        else if (username.length < 3) { this.showFieldError('adminUsername', 'Use at least 3 characters'); valid = false; }
        else if (!/^[a-zA-Z0-9_-]+$/.test(username)) { this.showFieldError('adminUsername', 'Use only letters, numbers, - and _'); valid = false; }
        if (password.length < 8) { this.showFieldError('adminPassword', 'Use at least 8 characters'); valid = false; }
        return valid;
    },

    showFieldError(name, msg) {
        const el = document.getElementById(`error-${name}`);
        const input = document.querySelector(`input[name="${name}"]`) || document.getElementById(name);
        if (input) {
            input.classList.add('invalid');
            input.parentElement.classList.add('shake');
            setTimeout(() => input.parentElement.classList.remove('shake'), 500);
            // A problem inside the collapsed section must not stay hidden
            const advanced = input.closest('details');
            if (advanced) advanced.open = true;
        }
        if (el) el.textContent = msg;
    },

    buildConfigFromForm() {
        const dbType = document.querySelector('input[name="dbType"]:checked').value;
        const privacy = document.querySelector('input[name="privacyMode"]:checked')?.value || 'STANDARD';
        return {
            adminUsername: document.getElementById('admin-username').value.trim(),
            adminPassword: document.getElementById('admin-password').value,
            serverSalt: document.getElementById('server-salt').value,
            privacyMode: privacy,
            allowedOrigins: document.querySelector('input[name="allowedOrigins"]').value,
            database: {
                type: dbType,
                sqlitePath: document.querySelector('input[name="dbSqlitePath"]').value,
                pgHost: document.querySelector('input[name="dbPgHost"]').value,
                pgPort: parseInt(document.querySelector('input[name="dbPgPort"]').value) || 5432,
                pgName: document.querySelector('input[name="dbPgName"]').value,
                pgUsername: document.querySelector('input[name="dbPgUsername"]').value,
                pgPassword: document.querySelector('input[name="dbPgPassword"]').value,
                pgMaxPoolSize: 3
            },
            server: {
                port: parseInt(document.querySelector('input[name="serverPort"]').value) || 8080,
                isDevelopment: document.querySelector('input[name="isDevelopment"]').checked
            },
            geoip: { databasePath: "src/main/resources/geo/geolite2-city.mmdb" },
            rateLimit: {
                perIp: parseInt(document.querySelector('input[name="rateLimitPerIp"]').value) || 1000,
                perApiKey: parseInt(document.querySelector('input[name="rateLimitPerApiKey"]').value) || 10000
            }
        };
    },

    async submitConfiguration() {
        if (!this.validate()) return;
        document.getElementById('loading-overlay').style.display = 'flex';
        try {
            const response = await fetch('/setup/api/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(this.buildConfigFromForm())
            });
            const data = await response.json();
            document.getElementById('loading-overlay').style.display = 'none';
            if (response.ok && data.success) {
                document.getElementById('success-modal').style.display = 'flex';
                this.pollForServiceReady();
            } else if (response.status === 403) {
                // Setup closed while the page was open, or someone finished it: show which
                this.checkSetupStatus();
            } else if (data.errors) {
                Object.keys(data.errors).forEach(k => this.showFieldError(k, data.errors[k]));
                // A field without a message line of its own (PostgreSQL, port, rate limits) still gets its message shown
                const unplaced = Object.keys(data.errors).filter(k => !document.getElementById(`error-${k}`));
                if (unplaced.length) this.showError(unplaced.map(k => data.errors[k]).join(' '));
            } else {
                this.showError(data.error || 'Setup failed');
            }
        } catch (e) {
            document.getElementById('loading-overlay').style.display = 'none';
            this.showError('Connection failed.');
        }
    },

    async pollForServiceReady() {
        const poll = async () => {
            try {
                const response = await fetch('/setup/api/status');
                const data = await response.json();
                if (!data.setupNeeded && data.servicesReady) { this.startCountdown(); return; }
            } catch (e) {}
            setTimeout(poll, 1000);
        };
        poll();
    },

    startCountdown() {
        let seconds = 5;
        const tick = () => {
            seconds--;
            if (document.getElementById('countdown-number')) document.getElementById('countdown-number').textContent = seconds;
            if (document.getElementById('countdown-bar')) document.getElementById('countdown-bar').style.width = `${((5 - seconds) / 5) * 100}%`;
            if (seconds <= 0) window.location.href = '/login';
            else setTimeout(tick, 1000);
        };
        setTimeout(tick, 1000);
    },

    // The error dialog takes the focus, and gives it back to where it was when closed (button, Enter or Escape)
    showError(msg) {
        const modal = document.getElementById('error-modal');
        const close = document.getElementById('error-close');
        const before = document.activeElement;
        document.getElementById('error-message').textContent = msg;
        modal.style.display = 'flex';
        close.focus();
        const done = (e) => {
            if (e.type === 'keydown' && e.key !== 'Escape') return;
            modal.style.display = 'none';
            close.removeEventListener('click', done);
            modal.removeEventListener('keydown', done);
            if (before && before.focus) before.focus();
        };
        close.addEventListener('click', done);
        modal.addEventListener('keydown', done);
    },

    /** 20 characters from an alphabet without look-alikes (no 0/O, 1/l/I), drawn without modulo bias. */
    generatePassword() {
        const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
        const limit = 256 - (256 % alphabet.length);
        let password = '';
        while (password.length < 20) {
            for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
                if (byte < limit && password.length < 20) password += alphabet[byte % alphabet.length];
            }
        }
        return password;
    },

    async copyText(text, button) {
        const label = button.textContent;
        try {
            await navigator.clipboard.writeText(text);
            button.textContent = 'Copied';
        } catch (e) {
            // No clipboard outside secure contexts (plain HTTP on a public host)
            button.textContent = 'Select and copy it';
        }
        setTimeout(() => { button.textContent = label; }, 2000);
    }
};

document.addEventListener('DOMContentLoaded', () => SetupWizard.init());
