/**
 * state.js - Game State & Logic Manager
 * Handles current session, move history, hints, and localStorage.
 */

const MAX_MISTAKES = 3;

class SudokuState {
    constructor(engine) {
        this.engine = engine;
        this.game = {
            puzzle: [],
            solved: [],
            currentBoard: [],
            initialBoard: [], // To prevent editing starting numbers
            notes: [], // 3D array [row][col][note_values]
            mistakes: 0,
            hintUsed: 0,
            difficulty: 'medium',
            status: 'playing', // 'playing', 'won', 'lost'
            startTime: null,   // Timestamp of the current timing run; null while stopped
            elapsedMs: null,   // Accumulated elapsed time while the timer is stopped
        };
        this.history = [];
        this.redoStack = [];
    }

    /**
     * Completely wipes the game state and localStorage to start from scratch
     */
    startFromScratch(difficulty = 'medium') {
        localStorage.removeItem('sudoku_save');
        this.history = [];
        this.redoStack = [];
        this.newGame(difficulty);
    }

    /**
     * Resets only the current board to its initial clues without generating a new puzzle
     */
    resetCurrentBoard() {
        this.game.currentBoard = this.game.initialBoard.map(row => [...row]);
        this.game.mistakes = 0;
        this.game.status = 'playing';
        this.history = [];
        this.redoStack = [];
        this.startTimer();
        this.saveToLocalStorage();
    }

    /**
     * Starts a new game with the specified difficulty
     */
    newGame(difficulty = 'medium') {
        const { puzzle, solved } = this.engine.generatePuzzle(difficulty);

        this.game.puzzle = puzzle;
        this.game.solved = solved;
        this.game.initialBoard = puzzle.map(row => [...row]);
        this.game.currentBoard = puzzle.map(row => [...row]);
        this.game.notes = Array.from({ length: 9 }, () =>
            Array.from({ length: 9 }, () => [])
        );
        this.game.difficulty = difficulty;
        this.game.mistakes = 0;
        this.game.hintUsed = 0;
        this.game.status = 'playing';

        this.history = [];
        this.redoStack = [];

        this.startTimer();
        this.saveToLocalStorage();
    }

    /**
     * Toggles a number in the notes for a specific cell
     */
    toggleNote(row, col, val) {
        if (this.game.status !== 'playing') return false;
        if (this.game.initialBoard[row][col] !== 0) return false;

        const cellNotes = this.game.notes[row][col];
        const index = cellNotes.indexOf(val);
        const added = index === -1;

        this.history.push({ type: 'note', row, col, val, added });
        this.redoStack = [];

        if (added) {
            cellNotes.push(val);
            cellNotes.sort(); // Keep sorted for display
        } else {
            cellNotes.splice(index, 1); // Remove if exists
        }

        this.saveToLocalStorage();
        return true;
    }

    /**
     * Sets a value in the current board
     */
    setCell(row, col, val) {
        if (this.game.status !== 'playing') return false;
        if (this.game.initialBoard[row][col] !== 0) return false; // Cannot change initial clues

        const prevVal = this.game.currentBoard[row][col];
        if (prevVal === val) return true;

        const isMistake = val !== 0 && val !== this.game.solved[row][col];
        const clearedNotes = this.game.notes[row][col].length > 0
            ? [...this.game.notes[row][col]]
            : null;

        // Push to history for undo
        this.history.push({ type: 'value', row, col, prevVal, newVal: val, mistake: isMistake, clearedNotes });
        this.redoStack = []; // Clear redo on new move

        this.game.currentBoard[row][col] = val;

        if (val !== 0) {
            // Clear notes for this cell when a value is placed
            this.game.notes[row][col] = [];

            if (isMistake) {
                this.game.mistakes++;
                if (this.game.mistakes >= MAX_MISTAKES) {
                    this.game.status = 'lost';
                    this.stopTimer();
                }
            }
        }

        this.checkWinCondition();
        this.saveToLocalStorage();
        return true;
    }

    undo() {
        if (this.game.status !== 'playing') return false;
        if (this.history.length === 0) return false;

        const move = this.history.pop();
        this.redoStack.push(move);
        this._applyMove(move, 'undo');
        this.saveToLocalStorage();
        return true;
    }

    redo() {
        if (this.game.status !== 'playing') return false;
        if (this.redoStack.length === 0) return false;

        const move = this.redoStack.pop();
        this.history.push(move);
        this._applyMove(move, 'redo');
        this.saveToLocalStorage();
        return true;
    }

    /**
     * Applies a history command in either direction, keeping the
     * mistake counter and pencil notes consistent.
     */
    _applyMove(move, direction) {
        const type = move.type || 'value'; // Legacy saves may lack the type field

        if (type === 'value') {
            const val = direction === 'undo' ? move.prevVal : move.newVal;
            this.game.currentBoard[move.row][move.col] = val;

            // Undoing a wrong entry gives the mistake back; redoing takes it
            if (move.mistake) {
                this.game.mistakes = direction === 'undo'
                    ? Math.max(0, this.game.mistakes - 1)
                    : this.game.mistakes + 1;
            }

            if (val === 0 && direction === 'undo' && move.clearedNotes) {
                // Restoring an emptied cell: bring back the notes it had before
                this.game.notes[move.row][move.col] = [...move.clearedNotes];
            } else if (val !== 0) {
                this.game.notes[move.row][move.col] = [];
            }
        } else if (type === 'note') {
            const cellNotes = this.game.notes[move.row][move.col];
            const index = cellNotes.indexOf(move.val);
            // Undo reverses a toggle; redo re-applies it
            const shouldAdd = direction === 'undo' ? !move.added : move.added;

            if (shouldAdd && index === -1) {
                cellNotes.push(move.val);
                cellNotes.sort();
            } else if (!shouldAdd && index > -1) {
                cellNotes.splice(index, 1);
            }
        }
    }

    getHint() {
        if (this.game.status !== 'playing') return null;

        const hint = this._findHint();
        if (hint) this.game.hintUsed++; // Only count hints that were actually given
        return hint;
    }

    _findHint() {
        const board = this.game.currentBoard;
        const size = 9;
        const boxSize = 3;

        // Strategy 1: Naked Singles — find cells where only one candidate remains
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                if (board[r][c] !== 0) continue;

                const candidates = [];
                for (let v = 1; v <= 9; v++) {
                    if (this.engine.isValid(board, r, c, v)) candidates.push(v);
                }

                if (candidates.length === 1) {
                    this.setCell(r, c, candidates[0]);
                    return { row: r, col: c, val: candidates[0], reason: 'nakedSingle' };
                }
            }
        }

        // Strategy 2: Hidden Singles — for each unit (row/col/box), find values that can only go in one place
        for (let u = 0; u < size * 3; u++) {
            const isRow = u < size;
            const isBox = u >= size * 2;

            let unitCells = [];
            if (isRow) {
                for (let k = 0; k < size; k++) unitCells.push({r: u, c: k});
            } else if (!isBox) {
                for (let k = 0; k < size; k++) unitCells.push({r: k, c: u - size});
            } else {
                const bx = u - size * 2;
                const br = bx % boxSize, bc = Math.floor(bx / boxSize);
                for (let i = 0; i < boxSize; i++) {
                    for (let j = 0; j < boxSize; j++) {
                        unitCells.push({r: bc * boxSize + i, c: br * boxSize + j});
                    }
                }
            }

            let regionVals = new Set();
            for (const cell of unitCells) {
                if (board[cell.r][cell.c] !== 0) regionVals.add(board[cell.r][cell.c]);
            }

            for (let val = 1; val <= size; val++) {
                if (regionVals.has(val)) continue;

                let validPlacements = [];
                for (const cell of unitCells) {
                    if (board[cell.r][cell.c] !== 0) continue;
                    if (this.engine.isValid(board, cell.r, cell.c, val)) validPlacements.push(cell);
                }

                if (validPlacements.length === 1) {
                    const p = validPlacements[0];
                    this.setCell(p.r, p.c, val);
                    return { row: p.r, col: p.c, val, reason: 'hiddenSingle' };
                }
            }
        }

        // Fallback: take the first empty cell from the known solution.
        // Routed through setCell so history, mistake counting and the win
        // check all stay consistent.
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                if (board[r][c] === 0) {
                    const val = this.game.solved[r][c];
                    this.setCell(r, c, val);
                    return { row: r, col: c, val, reason: 'forced' };
                }
            }
        }

        return null;
    }

    checkWinCondition() {
        for (let r = 0; r < 9; r++) {
            for (let c = 0; c < 9; c++) {
                if (this.game.currentBoard[r][c] !== this.game.solved[r][c]) return;
            }
        }
        this.game.status = 'won';
        this.stopTimer();
    }

    startTimer() {
        this.stopTimer();
        this.game.startTime = Date.now();
        this.game.elapsedMs = null;
    }

    stopTimer() {
        // Freeze the clock by accumulating elapsed time into elapsedMs
        if (this.game.startTime !== null && this.game.startTime !== undefined) {
            this.game.elapsedMs = (this.game.elapsedMs || 0) + (Date.now() - this.game.startTime);
            this.game.startTime = null;
        }
    }

    formatTime() {
        let elapsed;
        if (this.game.startTime) {
            elapsed = Math.floor((Date.now() - this.game.startTime) / 1000);
        } else if (this.game.elapsedMs) {
            elapsed = Math.floor(this.game.elapsedMs / 1000);
        } else {
            elapsed = 0;
        }
        const mins = Math.floor(elapsed / 60);
        const secs = elapsed % 60;
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }

    saveToLocalStorage() {
        try {
            localStorage.setItem('sudoku_save', JSON.stringify({
                savedAt: Date.now(),
                game: this.game,
                history: this.history
            }));
        } catch (e) {
            // Storage unavailable (private mode / quota exceeded) —
            // the game simply continues in memory only.
        }
    }

    loadFromLocalStorage() {
        let data;
        try {
            data = JSON.parse(localStorage.getItem('sudoku_save'));
        } catch (e) {
            return false;
        }

        // Validate shape before overwriting state
        if (!data || !this._isValidGame(data.game)) return false;

        this.game = data.game;
        this.history = Array.isArray(data.history) ? data.history : [];
        this.redoStack = [];

        if (this.game.status === 'playing') {
            // Resume the clock, preserving whatever was elapsed when the
            // session was last saved (refresh, tab close, etc.)
            const savedAt = typeof data.savedAt === 'number' ? data.savedAt : Date.now();
            const elapsedBefore = this.game.startTime
                ? Math.max(0, savedAt - this.game.startTime)
                : 0;
            this.game.startTime = Date.now() - elapsedBefore;
            this.game.elapsedMs = null;
        }
        return true;
    }

    _isValidGame(g) {
        if (!g) return false;

        const isBoard = (b) =>
            Array.isArray(b) && b.length === 9 &&
            b.every(row => Array.isArray(row) && row.length === 9);

        if (!isBoard(g.currentBoard) || !isBoard(g.initialBoard) || !isBoard(g.solved)) return false;

        const isNotes = (n) =>
            Array.isArray(n) && n.length === 9 &&
            n.every(row => Array.isArray(row) && row.length === 9 && row.every(Array.isArray));

        if (!isNotes(g.notes)) return false;
        if (typeof g.mistakes !== 'number') return false;
        if (!['playing', 'won', 'lost'].includes(g.status)) return false;

        return true;
    }
}

window.SudokuState = SudokuState;