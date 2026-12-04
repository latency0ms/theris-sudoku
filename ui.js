/**
 * ui.js - User Interface Bridge
 * Connects the SudokuEngine and SudokuState to the DOM.
 */

class SudokuUI {
    constructor() {
        this.engine = new SudokuEngine();
        this.state = new SudokuState(this.engine);

        this.selectedCell = null; // {row, col}
        this.noteMode = false; // Toggle for note entry

        // Shared AudioContext to prevent browser throttling
        this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        // Browsers keep the context suspended until a user gesture; unlock it on first interaction
        const unlockAudio = () => {
            if (this.audioCtx.state === 'suspended') this.audioCtx.resume();
        };
        window.addEventListener('pointerdown', unlockAudio, { once: true });
        window.addEventListener('keydown', unlockAudio, { once: true });

        // DOM Elements
        this.gridEl = document.getElementById('sudoku-grid');
        this.timerEl = document.getElementById('timer');
        this.overlayEl = document.getElementById('overlay');
        this.modalTitle = document.getElementById('modal-title');
        this.modalMsg = document.getElementById('modal-msg');
        this.noteToggleBtn = document.getElementById('note-toggle');

        // Cell element cache for in-place rendering:
        // this.cellEls[row][col] = { cell, valueEl, noteEls }
        this.cellEls = [];

        this.init();
    }

    init() {
        // Restore saved theme
        const savedTheme = localStorage.getItem('sudoku_theme');
        if (savedTheme) this.setTheme(savedTheme);

        // Theme selection active state
        document.querySelectorAll('.btn-theme').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.theme === savedTheme || (!savedTheme && btn.dataset.theme === 'default'));
        });

        // Build the grid shell once; values are updated in place afterwards
        this.buildGrid();

        // Resume a saved session if one exists, otherwise start fresh
        if (this.state.loadFromLocalStorage()) {
            this.renderGrid();
            this.updateTimerDisplay();
            this.syncDifficultyButtons(this.state.game.difficulty);
            if (this.state.game.status === 'won') this.showGameOver(true, true);
            else if (this.state.game.status === 'lost') this.showGameOver(false, true);
        } else {
            this.startNewGame('medium');
        }

        this.setupEventListeners();
    }

    /**
     * Starts a new game with selected difficulty
     */
    startNewGame(difficulty) {
        this.selectedCell = null; // Reset selection for new game
        this.setNoteMode(false);
        this.state.newGame(difficulty);
        this.syncDifficultyButtons(difficulty);
        this.renderGrid();
        this.updateTimerDisplay();
        this.overlayEl.classList.add('hidden');
    }

    setTheme(theme) {
        if (theme === 'default') {
            document.documentElement.removeAttribute('data-theme');
        } else {
            document.documentElement.setAttribute('data-theme', theme);
        }
        // Let the particle background pick up the new accent color
        document.dispatchEvent(new CustomEvent('themechange'));
    }

    /**
     * Builds the 81 cells (grouped in ARIA rows) exactly once.
     * renderGrid() then mutates them in place — no teardown, no layout shift.
     */
    buildGrid() {
        this.gridEl.innerHTML = '';
        this.cellEls = [];

        for (let r = 0; r < 9; r++) {
            const rowEl = document.createElement('div');
            rowEl.className = 'grid-row';
            rowEl.setAttribute('role', 'row');
            this.cellEls[r] = [];

            for (let c = 0; c < 9; c++) {
                const cell = document.createElement('div');
                cell.className = 'cell';
                cell.setAttribute('role', 'gridcell');
                cell.setAttribute('aria-label', `Row ${r + 1}, column ${c + 1}`);
                cell.addEventListener('click', () => this.selectCell(r, c));

                const notesEl = document.createElement('div');
                notesEl.className = 'cell-notes';
                const noteEls = [];
                for (let n = 1; n <= 9; n++) {
                    const noteDigit = document.createElement('div');
                    noteDigit.className = 'note-digit';
                    notesEl.appendChild(noteDigit);
                    noteEls.push(noteDigit);
                }

                const valueEl = document.createElement('span');
                valueEl.className = 'cell-value';

                cell.appendChild(notesEl);
                cell.appendChild(valueEl);
                rowEl.appendChild(cell);
                this.cellEls[r][c] = { cell, valueEl, noteEls };
            }

            this.gridEl.appendChild(rowEl);
        }
    }

    setupEventListeners() {
        // Theme Selection
        document.querySelectorAll('.btn-theme').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const theme = e.currentTarget.dataset.theme;
                this.setTheme(theme);
                if (theme === 'default') {
                    localStorage.removeItem('sudoku_theme');
                } else {
                    localStorage.setItem('sudoku_theme', theme);
                }

                document.querySelectorAll('.btn-theme').forEach(b => b.classList.remove('active'));
                e.currentTarget.classList.add('active');
            });
        });

        // Difficulty Selection
        document.querySelectorAll('.btn-diff').forEach(btn => {
            btn.addEventListener('click', (e) => {
                this.startNewGame(e.currentTarget.dataset.diff);
            });
        });

        // Numeric Keypad
        document.querySelectorAll('.num-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const val = parseInt(btn.dataset.val);
                this.handleInput(val);
            });
        });

        // Action Buttons
        document.getElementById('undo-btn').addEventListener('click', () => {
            if (this.state.undo()) {
                this.renderGrid();
                this.playAudio('undo');
            }
        });
        document.getElementById('redo-btn').addEventListener('click', () => {
            if (this.state.redo()) {
                this.renderGrid();
                this.playAudio('redo');
            }
        });
        document.getElementById('hint-btn').addEventListener('click', () => {
            if (this.state.getHint()) {
                this.renderGrid();
                this.playAudio('hint');
                if (this.state.game.status === 'won') this.showGameOver(true);
            }
        });

        this.noteToggleBtn.addEventListener('click', () => this.setNoteMode(!this.noteMode));

        // Clear button
        document.getElementById('clear-btn').addEventListener('click', () => {
            if (this.selectedCell) {
                this.handleInput(0);  // Clear the cell by setting it to 0
                this.playAudio('input');
            }
        });

        // Restart Button
        document.getElementById('restart-btn').addEventListener('click', () => {
            this.startNewGame(this.state.game.difficulty);
        });

        // Keyboard Support
        window.addEventListener('keydown', (e) => {
            if (e.ctrlKey && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                if (e.shiftKey) this.handleRedo();
                else this.handleUndo();
            } else if (e.ctrlKey && e.key.toLowerCase() === 'y') {
                e.preventDefault();
                this.handleRedo();
            } else if (e.key >= '1' && e.key <= '9') {
                this.flashNumpad(e.key);
                this.handleInput(parseInt(e.key));
            } else if (e.key === 'Backspace' || e.key === 'Delete') {
                this.handleInput(0);
            } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'n') {
                // Keyboard shortcut to toggle Note Mode
                this.setNoteMode(!this.noteMode);
            } else if (e.key.startsWith('Arrow')) {
                e.preventDefault();
                this.moveSelection(e.key);
            }
        });

        // Start timer loop for UI update
        setInterval(() => this.updateTimerDisplay(), 1000);
    }

    handleUndo() {
        if (this.state.undo()) {
            this.renderGrid();
            this.playAudio('undo');
        }
    }

    handleRedo() {
        if (this.state.redo()) {
            this.renderGrid();
            this.playAudio('redo');
        }
    }

    setNoteMode(active) {
        this.noteMode = active;
        this.noteToggleBtn.classList.toggle('active', active);
        this.noteToggleBtn.setAttribute('aria-pressed', String(active));
        if (active) this.playAudio('input');
    }

    syncDifficultyButtons(difficulty) {
        document.querySelectorAll('.btn-diff').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.diff === difficulty);
        });
    }

    handleInput(val) {
        if (!this.selectedCell) return;
        const { row, col } = this.selectedCell;

        if (this.noteMode && val !== 0) {
            if (this.state.toggleNote(row, col, val)) {
                this.renderGrid();
                this.playAudio('input');
            }
            return;
        }

        const success = this.state.setCell(row, col, val);
        if (success) {
            if (val !== 0 && val !== this.state.game.solved[row][col]) {
                this.playAudio('error');
                this.triggerErrorAnimation(row, col);
            } else {
                this.playAudio('input');
                if (val !== 0) this.flashValue(row, col);
            }
            this.renderGrid();
        }

        if (this.state.game.status === 'won') this.showGameOver(true);
        if (this.state.game.status === 'lost') this.showGameOver(false);
    }

    renderGrid() {
        if (!this.state || !this.state.game || !this.state.game.currentBoard) {
            console.error('Game state not initialized');
            return;
        }

        const board = this.state.game.currentBoard;
        const initial = this.state.game.initialBoard;
        const notes = this.state.game.notes;
        const sel = this.selectedCell;

        for (let r = 0; r < 9; r++) {
            for (let c = 0; c < 9; c++) {
                const { cell, valueEl, noteEls } = this.cellEls[r][c];
                const val = board[r][c];

                // Base state classes
                cell.classList.toggle('initial', initial[r][c] !== 0);
                cell.classList.toggle('user-input', initial[r][c] === 0 && val !== 0);

                // Selection & highlighting logic
                let isSelected = false;
                let isHighlight = false;
                if (sel) {
                    isSelected = sel.row === r && sel.col === c;
                    if (!isSelected) {
                        const sameBox = Math.floor(sel.row / 3) === Math.floor(r / 3) &&
                                        Math.floor(sel.col / 3) === Math.floor(c / 3);
                        isHighlight = sel.row === r || sel.col === c || sameBox ||
                                      (val !== 0 && val === board[sel.row][sel.col]);
                    }
                }
                cell.classList.toggle('selected', isSelected);
                cell.classList.toggle('highlight', isHighlight);

                // Value vs. pencil notes
                if (val === 0) {
                    valueEl.textContent = '';
                    cell.classList.add('show-notes');
                    for (let n = 1; n <= 9; n++) {
                        noteEls[n - 1].textContent = notes[r][c].includes(n) ? String(n) : '';
                    }
                } else {
                    valueEl.textContent = String(val);
                    cell.classList.remove('show-notes');
                }
            }
        }
    }

    selectCell(row, col) {
        this.selectedCell = { row, col };
        this.renderGrid();
    }

    /**
     * Arrow-key navigation with edge wrapping
     */
    moveSelection(key) {
        if (!this.selectedCell) {
            this.selectedCell = { row: 0, col: 0 };
        } else {
            let { row, col } = this.selectedCell;
            if (key === 'ArrowUp') row = (row + 8) % 9;
            else if (key === 'ArrowDown') row = (row + 1) % 9;
            else if (key === 'ArrowLeft') col = (col + 8) % 9;
            else if (key === 'ArrowRight') col = (col + 1) % 9;
            this.selectedCell = { row, col };
        }
        this.renderGrid();
    }

    updateTimerDisplay() {
        this.timerEl.textContent = this.state.formatTime();
    }

    flashValue(row, col) {
        const valueEl = this.cellEls[row][col].valueEl;
        valueEl.classList.remove('pop');
        void valueEl.offsetWidth; // restart the animation
        valueEl.classList.add('pop');
        setTimeout(() => valueEl.classList.remove('pop'), 300);
    }

    flashNumpad(key) {
        const btn = document.querySelector(`.num-btn[data-val="${key}"]`);
        if (!btn) return;
        btn.classList.add('flash');
        setTimeout(() => btn.classList.remove('flash'), 150);
    }

    triggerEndGlow(won) {
        const container = document.querySelector('.app-container');
        container.classList.remove('glow-win', 'glow-lose');
        void container.offsetWidth;
        container.classList.add(won ? 'glow-win' : 'glow-lose');
        clearTimeout(this._glowTimer);
        this._glowTimer = setTimeout(() => container.classList.remove('glow-win', 'glow-lose'), 2000);
    }

    triggerErrorAnimation(row, col) {
        const cell = this.cellEls[row][col].cell;
        cell.classList.remove('error');
        void cell.offsetWidth; // Force reflow so the shake animation can restart
        cell.classList.add('error');
        setTimeout(() => cell.classList.remove('error'), 400);
    }

    showGameOver(won, silent = false) {
        if (!silent) {
            if (won) {
                Confetti.shoot();
                this.playCheeringSound();
            } else {
                this.playSadSound();
            }
            this.triggerEndGlow(won);

            // Replay the modal entrance animation
            const modal = this.overlayEl.querySelector('.modal');
            modal.style.animation = 'none';
            void modal.offsetWidth;
            modal.style.animation = '';
        }
        this.modalTitle.textContent = won ? 'Puzzle Solved!' : 'Game Over';
        this.modalMsg.textContent = won
            ? `Great job! Time: ${this.state.formatTime()}`
            : 'You made too many mistakes.';
        this.overlayEl.classList.remove('hidden');
    }

    /**
     * Plays a 5-note descending minor-scale melody to convey "pity" on loss.
     * Designed same audio pipeline as existing sounds — no external assets needed.
     */
    playSadSound() {
        const now = this.audioCtx.currentTime;

        const melody = [220, 196, 175, 165, 147]; // A3 → G#3 → F#3 → E3 → D3

        melody.forEach((freq, i) => {
            const start = now + i * 0.4;
            const dur = 0.38;

            const osc = this.audioCtx.createOscillator();
            const gain = this.audioCtx.createGain();

            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, start);

            gain.gain.setValueAtTime(0, start);
            gain.gain.linearRampToValueAtTime(0.1, start + 0.04);     // attack
            gain.gain.exponentialRampToValueAtTime(0.008, start + dur); // release into silence

            osc.connect(gain);
            gain.connect(this.audioCtx.destination);

            osc.start(start);
            osc.stop(start + dur + 0.01);
        });

        // No need to close context - we're using a shared one
    }

    /**
     * Plays a bright, ascending major-scale fanfare to celebrate winning.
     * Uses two overlapping arpeggios for richness — same Web Audio pipeline.
     */
    playCheeringSound() {
        const now = this.audioCtx.currentTime;

        // Two overlapping major-scale arpeggio patterns
        // Pattern A: higher voice (C5 → E5 → G5 → C6 pattern)
        const patA = [523, 659, 784, 1047];
        // Pattern B: lower harmonizing voice (G4 → C5 → E5 → G5 pattern)
        const patB = [392, 523, 659, 784];

        [patA, patB].forEach((pattern, track) => {
            pattern.forEach((freq, i) => {
                const start = now + i * 0.15;
                const dur = 0.25;

                const osc = this.audioCtx.createOscillator();
                const gain = this.audioCtx.createGain();

                // Alternate between sine and triangle for timbre variety
                osc.type = track === 0 ? 'triangle' : 'sine';
                osc.frequency.setValueAtTime(freq, start);

                gain.gain.setValueAtTime(0, start);
                gain.gain.linearRampToValueAtTime(0.08, start + 0.03);     // attack
                gain.gain.setValueAtTime(0.06, start + dur - 0.05);        // sustain hold
                gain.gain.exponentialRampToValueAtTime(0.003, start + dur); // release

                osc.connect(gain);
                gain.connect(this.audioCtx.destination);

                osc.start(start);
                osc.stop(start + dur + 0.01);
            });
        });

        // No need to close context - we're using a shared one
    }

    /**
     * Simple Web Audio API beeps to avoid needing external mp3 files
     */
    playAudio(type) {
        if (this.audioCtx.state === 'suspended') this.audioCtx.resume();
        const now = this.audioCtx.currentTime;

        if (type === 'input') {
            // Magic Wand Sparkle effect: Rapidly ascending high-pitched tones
            const notes = [880, 1108, 1318, 1760]; // A5 -> C#6 -> E6 -> A6
            notes.forEach((freq, i) => {
                const startOffset = i * 0.04; // Play notes every 40ms
                const osc = this.audioCtx.createOscillator();
                const gain = this.audioCtx.createGain();

                osc.type = 'sine';
                osc.frequency.setValueAtTime(freq, now + startOffset);

                gain.gain.setValueAtTime(0, now + startOffset);
                gain.gain.linearRampToValueAtTime(0.1, now + startOffset + 0.01);
                gain.gain.exponentialRampToValueAtTime(0.01, now + startOffset + 0.15);

                osc.connect(gain);
                gain.connect(this.audioCtx.destination);
                osc.start(now + startOffset);
                osc.stop(now + startOffset + 0.15);
            });
        } else {
            const osc = this.audioCtx.createOscillator();
            const gain = this.audioCtx.createGain();
            osc.connect(gain);
            gain.connect(this.audioCtx.destination);

            if (type === 'error') {
                osc.frequency.setValueAtTime(150, now);
                gain.gain.setValueAtTime(0.2, now);
                gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
                osc.start(); osc.stop(now + 0.3);
            } else if (type === 'undo' || type === 'redo') {
                osc.frequency.setValueAtTime(600, now);
                gain.gain.setValueAtTime(0.1, now);
                gain.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
                osc.start(); osc.stop(now + 0.1);
            } else if (type === 'hint') {
                osc.frequency.setValueAtTime(880, now);
                gain.gain.setValueAtTime(0.1, now);
                gain.gain.exponentialRampToValueAtTime(0.01, now + 0.2);
                osc.start(); osc.stop(now + 0.2);
            }
        }
    }
}

// Initialize the app
window.addEventListener('DOMContentLoaded', () => {
    new SudokuUI();
});