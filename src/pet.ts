export interface PetAnimation {
  url: string;
  frameCount: number;
  duration: number;
}

export interface PetProfile {
  id: string;
  name: string;
  animations: {
    idle: PetAnimation;
    walk: PetAnimation;
    dash: PetAnimation;
    sleep: PetAnimation;
    hurt: PetAnimation;
    roll: PetAnimation;
  };
}

export const CAT_PROFILE: PetProfile = {
  id: 'cat',
  name: 'Котик',
  animations: {
    idle: { url: '/cat-idle.png', frameCount: 8, duration: 0.9 },
    walk: { url: '/cat-walk.png', frameCount: 8, duration: 0.8 },
    dash: { url: '/cat-dash.png', frameCount: 6, duration: 0.6 },
    sleep: { url: '/cat-sleep.png', frameCount: 5, duration: 1.5 },
    hurt: { url: '/cat-hurt.png', frameCount: 3, duration: 0.6 },
    roll: { url: '/cat-roll.png', frameCount: 7, duration: 0.8 },
  },
};

const PET_SIZE = 64;

export class PetManager {
  private currentState: keyof PetProfile['animations'] = 'idle';
  private currentX = 0;
  private currentY = 0;
  private targetX = 0;
  private targetY = 0;
  private isBusy = false;
  private isSuspended = false;
  private wanderTimeout: ReturnType<typeof setTimeout> | null = null;
  private animationFrame: number | null = null;

  constructor(
    private readonly element: HTMLElement,
    private readonly playground: HTMLElement,
    private readonly profile: PetProfile = CAT_PROFILE,
  ) {
    this.resetPosition();
    this.setState('idle');
    window.addEventListener('resize', () => this.keepInsidePlayground());
    this.scheduleWander();
  }

  public setSuspended(suspended: boolean) {
    this.isSuspended = suspended;
    if (suspended) {
      this.stopWandering();
      this.element.style.display = 'none';
      return;
    }

    this.element.style.display = 'block';
    this.keepInsidePlayground();
    this.scheduleWander();
  }

  public setBusy(busy: boolean) {
    this.isBusy = busy;
    if (busy) {
      this.stopWandering();
    } else {
      this.setState('idle');
      this.scheduleWander();
    }
  }

  public setState(state: keyof PetProfile['animations']) {
    this.currentState = state;
    const animation = this.profile.animations[state];
    this.element.style.setProperty('--sprite-url', `url('${animation.url}')`);
    this.element.style.setProperty('--frame-count', animation.frameCount.toString());
    this.element.style.setProperty('--anim-duration', `${animation.duration}s`);
  }

  private scheduleWander() {
    this.stopWandering();
    if (!this.canWander()) return;

    const delay = 3500 + Math.random() * 5000;
    this.wanderTimeout = setTimeout(() => this.performWanderAction(), delay);
  }

  private performWanderAction() {
    if (!this.canWander()) return;

    if (Math.random() < 0.75) {
      const bounds = this.getBounds();
      this.targetX = Math.random() * bounds.width;
      this.targetY = Math.random() * bounds.height;
      this.element.style.transform = this.targetX >= this.currentX ? 'scaleX(1)' : 'scaleX(-1)';
      this.setState('walk');
      this.walkToTarget();
      return;
    }

    this.setState('roll');
    this.wanderTimeout = setTimeout(() => {
      if (!this.canWander()) return;
      this.setState('idle');
      this.scheduleWander();
    }, 800);
  }

  private walkToTarget() {
    if (!this.canWander()) return;

    const dx = this.targetX - this.currentX;
    const dy = this.targetY - this.currentY;
    const distance = Math.hypot(dx, dy);
    const speed = 1.5;

    if (distance <= speed) {
      this.currentX = this.targetX;
      this.currentY = this.targetY;
      this.renderPosition();
      this.setState('idle');
      this.scheduleWander();
      return;
    }

    this.currentX += (dx / distance) * speed;
    this.currentY += (dy / distance) * speed;
    this.renderPosition();
    this.animationFrame = requestAnimationFrame(() => this.walkToTarget());
  }

  private resetPosition() {
    const bounds = this.getBounds();
    this.currentX = Math.max(0, (bounds.width - PET_SIZE) / 2);
    this.currentY = Math.max(0, bounds.height - PET_SIZE - 12);
    this.targetX = this.currentX;
    this.targetY = this.currentY;
    this.renderPosition();
  }

  private keepInsidePlayground() {
    const bounds = this.getBounds();
    this.currentX = this.clamp(this.currentX, 0, bounds.width);
    this.currentY = this.clamp(this.currentY, 0, bounds.height);
    this.targetX = this.clamp(this.targetX, 0, bounds.width);
    this.targetY = this.clamp(this.targetY, 0, bounds.height);
    this.renderPosition();
  }

  private getBounds() {
    return {
      left: this.playground.getBoundingClientRect().left,
      width: Math.max(0, this.playground.clientWidth - PET_SIZE),
      height: Math.max(0, this.playground.clientHeight - PET_SIZE),
    };
  }

  private renderPosition() {
    this.element.style.left = `${this.currentX}px`;
    this.element.style.top = `${this.currentY}px`;
  }

  private stopWandering() {
    if (this.wanderTimeout) {
      clearTimeout(this.wanderTimeout);
      this.wanderTimeout = null;
    }
    if (this.animationFrame !== null) {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
    }
  }

  private canWander() {
    return !this.isBusy && !this.isSuspended;
  }

  private clamp(value: number, min: number, max: number) {
    return Math.min(Math.max(value, min), max);
  }
}
