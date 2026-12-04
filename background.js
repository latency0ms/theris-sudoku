/**
 * background.js - Interactive Particle Network
 * Creates a dynamic constellation effect that reacts to mouse movement.
 */

class FogCloud {
    constructor(canvasWidth, canvasHeight) {
        this.radius = Math.random() * 300 + 200;
        this.x = Math.random() * canvasWidth;
        this.y = Math.random() * canvasHeight;
        this.vx = (Math.random() - 0.5) * 0.2;
        this.vy = (Math.random() - 0.5) * 0.2;
    }

    update(canvasWidth, canvasHeight) {
        this.x += this.vx;
        this.y += this.vy;

        if (this.x < -this.radius) this.x = canvasWidth + this.radius;
        if (this.x > canvasWidth + this.radius) this.x = -this.radius;
        if (this.y < -this.radius) this.y = canvasHeight + this.radius;
        if (this.y > canvasHeight + this.radius) this.y = -this.radius;
    }

    draw(ctx, rgb) {
        const gradient = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        gradient.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.08)`);
        gradient.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);

        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.fill();
    }
}

class Meteor {
    constructor(canvasWidth, canvasHeight) {
        // Real meteors travel a straight line: enter beyond the top/right
        // edge and streak toward the bottom-left
        const angle = (135 + (Math.random() - 0.5) * 30) * Math.PI / 180;
        this.speed = 14 + Math.random() * 14; // px per frame — fast, as in real life
        this.vx = Math.cos(angle) * this.speed;
        this.vy = Math.sin(angle) * this.speed;

        if (Math.random() < 0.5) {
            this.x = canvasWidth * (0.55 + Math.random() * 0.6);
            this.y = -20;
        } else {
            this.x = canvasWidth + 20;
            this.y = canvasHeight * Math.random() * 0.55;
        }

        this.tail = 70 + Math.random() * 160;   // streak length
        this.width = 1 + Math.random() * 1.5;   // thin trail
        this.maxLife = 45 + Math.random() * 60; // burn out after ~0.7-1.7s
        this.life = 0;
        this.flickerPhase = Math.random() * Math.PI * 2;
        this.w = canvasWidth;
        this.h = canvasHeight;
    }

    update() {
        this.x += this.vx;
        this.y += this.vy;
        this.life++;
        return this.life < this.maxLife &&
               this.x > -this.tail - 60 &&
               this.y < this.h + 60;
    }

    draw(ctx, rgb) {
        // Subtle brightness flicker, like a real meteor burning up
        const a = 0.75 + 0.25 * Math.sin(this.flickerPhase + this.life * 0.5);
        const dx = this.vx / this.speed;
        const dy = this.vy / this.speed;
        const tailX = this.x - dx * this.tail;
        const tailY = this.y - dy * this.tail;

        // Tail: white-hot head fading through the accent into transparency
        const grad = ctx.createLinearGradient(this.x, this.y, tailX, tailY);
        grad.addColorStop(0, `rgba(255, 255, 255, ${0.9 * a})`);
        grad.addColorStop(0.25, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${0.5 * a})`);
        grad.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = this.width;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(this.x, this.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();

        // Bright head
        const glow = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, 8);
        glow.addColorStop(0, `rgba(255, 255, 255, ${0.8 * a})`);
        glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(this.x, this.y, 8, 0, Math.PI * 2);
        ctx.fill();
    }
}

class BackgroundParticles {

    constructor() {
        this.canvas = document.getElementById('bg-canvas');
        this.ctx = this.canvas.getContext('2d');
        this.particles = [];
        this.mouse = { x: null, y: null };
        this.particleCount = 100;
        this.connectionDistance = 150;
        this.mouseInfluenceRadius = 200;
        this.fogClouds = [];
        this.fogCount = 6;
        this.accentRGB = [77, 171, 255]; // Deep Space blue fallback
        this.petalMode = false; // Sakura theme renders drifting petals
        this.meteorMode = true; // Deep Space theme renders shooting stars
        this.meteors = [];
        this.nextMeteorAt = 0;

        this.refreshAccent();
        document.addEventListener('themechange', () => this.refreshAccent());

        this.init();

    }

    /**
     * Reads --accent-color from the current theme so particles and mist
     * always match the selected palette.
     */
    refreshAccent() {
        const css = getComputedStyle(document.documentElement).getPropertyValue('--accent-color').trim();
        const match = /^#?([0-9a-f]{6})$/i.exec(css);
        if (match) {
            const n = parseInt(match[1], 16);
            this.accentRGB = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        }
        // The Sakura theme swaps constellation dots for falling petals
        this.petalMode = document.documentElement.getAttribute('data-theme') === 'sakura';

        // Shooting stars belong to the Deep Space (default) sky only
        const wasMeteorMode = this.meteorMode;
        this.meteorMode = document.documentElement.getAttribute('data-theme') === null;
        if (wasMeteorMode !== this.meteorMode) {
            this.meteors = [];
            this.nextMeteorAt = performance.now() + 400 + Math.random() * 1200;
        }
    }

    accentRGBA(alpha) {
        const [r, g, b] = this.accentRGB;
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }

    init() {
        this.resize();
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('mousemove', (e) => {
            this.mouse.x = e.clientX;
            this.mouse.y = e.clientY;
        });

        for (let i = 0; i < this.fogCount; i++) {
            this.fogClouds.push(new FogCloud(this.canvas.width, this.canvas.height));
        }

        for (let i = 0; i < this.particleCount; i++) {
            this.particles.push(new Particle(this.canvas.width, this.canvas.height));
        }

        this.animate();
    }


    resize() {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
    }

    animate() {
        requestAnimationFrame(() => this.animate());
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

        const petal = this.petalMode;

        // Shooting stars burn across the Deep Space sky
        if (this.meteorMode) {
            const now = performance.now();
            if (now >= this.nextMeteorAt) {
                this.meteors.push(new Meteor(this.canvas.width, this.canvas.height));
                if (Math.random() < 0.25) {
                    this.meteors.push(new Meteor(this.canvas.width, this.canvas.height));
                }
                this.nextMeteorAt = now + 600 + Math.random() * 2800;
            }
            this.meteors = this.meteors.filter(meteor => {
                const alive = meteor.update();
                if (alive) meteor.draw(this.ctx, this.accentRGB);
                return alive;
            });
        }

        // Draw Subtle Mist
        for (let cloud of this.fogClouds) {
            cloud.update(this.canvas.width, this.canvas.height);
            cloud.draw(this.ctx, this.accentRGB);
        }

        for (let i = 0; i < this.particles.length; i++) {

            const p = this.particles[i];
            p.update(this.mouse, this.canvas.width, this.canvas.height, petal);
            p.draw(this.ctx, this.accentRGB, petal);

            // Draw connections (constellation mode only — wires would
            // ruin the falling-petal effect)
            if (petal) continue;

            for (let j = i + 1; j < this.particles.length; j++) {
                const p2 = this.particles[j];
                const dist = this.getDistance(p, p2);
                if (dist < this.connectionDistance) {
                    this.ctx.beginPath();
                    this.ctx.strokeStyle = this.accentRGBA(1 - dist / this.connectionDistance);
                    this.ctx.lineWidth = 0.5;
                    this.ctx.moveTo(p.x, p.y);
                    this.ctx.lineTo(p2.x, p2.y);
                    this.ctx.stroke();
                }
            }
        }
    }

    getDistance(p1, p2) {
        return Math.hypot(p1.x - p2.x, p1.y - p2.y);
    }
}

class Particle {
    constructor(canvasWidth, canvasHeight) {
        this.x = Math.random() * canvasWidth;
        this.y = Math.random() * canvasHeight;
        this.vx = (Math.random() - 0.5) * 0.8;
        this.vy = (Math.random() - 0.5) * 0.8;
        this.radius = Math.random() * 2 + 1;
        // Petal-mode state (drifting sakura petal)
        this.rot = Math.random() * Math.PI * 2;
        this.rotSpeed = (Math.random() - 0.5) * 0.05;
        this.swayPhase = Math.random() * Math.PI * 2;
        this.swaySpeed = 0.005 + Math.random() * 0.02;
        this.fallSpeed = 0.12 + Math.random() * 0.45;
        this.alpha = 0.45 + Math.random() * 0.45;
    }

    update(mouse, canvasWidth, canvasHeight, petal) {
        if (petal) {
            this.updatePetal(mouse, canvasWidth, canvasHeight);
            return;
        }

        // Boundary bounce
        if (this.x < 0 || this.x > canvasWidth) this.vx *= -1;
        if (this.y < 0 || this.y > canvasHeight) this.vy *= -1;

        // Mouse interaction (repulsion/attraction)
        if (mouse.x !== null && mouse.y !== null) {
            const dx = this.x - mouse.x;
            const dy = this.y - mouse.y;
            const dist = Math.hypot(dx, dy);
            if (dist < 200) {
                const force = (200 - dist) / 200;
                this.vx += (dx / dist) * force * 0.1;
                this.vy += (dy / dist) * force * 0.1;
            }
        }

        // Apply friction to prevent infinite acceleration
        this.vx *= 0.99;
        this.vy *= 0.99;

        this.x += this.vx;
        this.y += this.vy;

        // Maintain a base movement speed
        if (Math.abs(this.vx) < 0.2) this.vx += (Math.random() - 0.5) * 0.1;
        if (Math.abs(this.vy) < 0.2) this.vy += (Math.random() - 0.5) * 0.1;
    }

    /**
     * Sakura-petal motion: gentle fall with horizontal sway, slow spin,
     * blown aside by the cursor, wrapping top-to-bottom like real petals.
     */
    updatePetal(mouse, canvasWidth, canvasHeight) {
        this.swayPhase += this.swaySpeed;
        this.rot += this.rotSpeed;

        this.x += Math.sin(this.swayPhase) * 0.4 + this.vx * 0.2;
        this.y += this.fallSpeed;

        // Cursor gust
        if (mouse.x !== null && mouse.y !== null) {
            const dx = this.x - mouse.x;
            const dy = this.y - mouse.y;
            const dist = Math.hypot(dx, dy);
            if (dist < 160 && dist > 0.001) {
                const force = (160 - dist) / 160;
                this.x += (dx / dist) * force * 1.6;
                this.y += (dy / dist) * force * 1.6;
            }
        }

        // Wrap: petals re-enter from the top, sides wrap horizontally
        if (this.y > canvasHeight + 10) {
            this.y = -10;
            this.x = Math.random() * canvasWidth;
        }
        if (this.x < -10) this.x = canvasWidth + 10;
        else if (this.x > canvasWidth + 10) this.x = -10;
    }

    draw(ctx, rgb, petal) {
        ctx.save();
        ctx.translate(this.x, this.y);

        if (petal) {
            ctx.rotate(this.rot);
            ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${this.alpha})`;
            this.drawPetalPath(ctx, this.radius * 2.5);
            ctx.fill();
            ctx.restore();
            return;
        }

        ctx.beginPath();
        ctx.arc(0, 0, this.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.6)`;
        ctx.fill();
        ctx.restore();
    }

    /**
     * Cherry-blossom petal silhouette: rounded base, two notched tip lobes.
     * Drawn centered at the origin, pointing "up" with size s.
     */
    drawPetalPath(ctx, s) {
        ctx.beginPath();
        ctx.moveTo(0, s);
        ctx.bezierCurveTo(-s, s * 0.25, -s * 0.85, -s * 0.55, -s * 0.45, -s * 0.95);
        ctx.quadraticCurveTo(-s * 0.18, -s * 0.7, 0, -s * 0.45);
        ctx.quadraticCurveTo(s * 0.18, -s * 0.7, s * 0.45, -s * 0.95);
        ctx.bezierCurveTo(s * 0.85, -s * 0.55, s, s * 0.25, 0, s);
        ctx.closePath();
    }
}

window.addEventListener('DOMContentLoaded', () => {
    new BackgroundParticles();
});
