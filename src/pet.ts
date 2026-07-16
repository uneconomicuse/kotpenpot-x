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

// In Vite dev server, sprites are served from / public root
export const CAT_PROFILE: PetProfile = {
  id: "cat",
  name: "Котик",
  animations: {
    idle: { url: "/cat-idle.png", frameCount: 8, duration: 0.9 },
    walk: { url: "/cat-walk.png", frameCount: 8, duration: 0.8 },
    dash: { url: "/cat-dash.png", frameCount: 6, duration: 0.6 },
    sleep: { url: "/cat-sleep.png", frameCount: 5, duration: 1.5 },
    hurt: { url: "/cat-hurt.png", frameCount: 3, duration: 0.6 },
    roll: { url: "/cat-roll.png", frameCount: 7, duration: 0.8 }
  }
};

export class PetManager {
  private element: HTMLElement;
  private track: HTMLElement;
  private currentProfile: PetProfile;
  private currentState: string = "idle";
  
  private currentX: number = 0;
  private targetX: number = 0;
  private isWandering: boolean = false;
  private wanderTimeout: any = null;
  private moveInterval: any = null;
  private isEnabled: boolean = true;
  private isBusy: boolean = false; // true during export/drag actions

  constructor(element: HTMLElement, track: HTMLElement, profile: PetProfile = CAT_PROFILE) {
    this.element = element;
    this.track = track;
    this.currentProfile = profile;
    
    // Load enabled state from localStorage
    const savedState = localStorage.getItem("pet-enabled");
    this.isEnabled = savedState !== "false";
    
    // Calculate initial position (centered)
    this.resetPosition();
    this.setState("idle");
    
    if (this.isEnabled) {
      this.startWandering();
    } else {
      this.hide();
    }
  }

  public setProfile(profile: PetProfile) {
    this.currentProfile = profile;
    this.setState(this.currentState); // Reload animation
  }

  public getProfile(): PetProfile {
    return this.currentProfile;
  }

  public toggle(enable: boolean) {
    this.isEnabled = enable;
    localStorage.setItem("pet-enabled", enable ? "true" : "false");
    
    if (enable) {
      this.show();
      this.startWandering();
    } else {
      this.hide();
      this.stopAllActions();
    }
  }

  public isPetEnabled(): boolean {
    return this.isEnabled;
  }

  public hide() {
    this.element.style.display = "none";
  }

  public show() {
    this.element.style.display = "block";
    this.resetPosition();
  }

  public setState(state: string) {
    this.currentState = state;
    const anim = (this.currentProfile.animations as any)[state.replace("-anim", "")];
    if (anim) {
      this.element.style.setProperty("--sprite-url", `url('${anim.url}')`);
      this.element.style.setProperty("--frame-count", anim.frameCount.toString());
      this.element.style.setProperty("--anim-duration", `${anim.duration}s`);
    }
  }

  public resetPosition() {
    const trackWidth = this.track.clientWidth || 288;
    this.currentX = (trackWidth - 64) / 2;
    this.targetX = this.currentX;
    this.element.style.left = `${this.currentX}px`;
    this.element.style.transform = "scaleX(1)";
  }

  public setBusy(busy: boolean) {
    this.isBusy = busy;
    if (busy) {
      this.stopWandering();
    } else {
      this.startWandering();
    }
  }

  // Moves the pet to a specific percentage along the track (for progress bar sync)
  public syncWithProgress(percent: number, state: string = "dash") {
    this.setBusy(true);
    this.setState(state);
    
    const trackWidth = this.track.clientWidth || 288;
    const maxLeft = trackWidth - 64;
    const targetLeft = (percent / 100) * maxLeft;
    
    // Face right
    this.element.style.transform = "scaleX(1)";
    this.element.style.left = `${targetLeft}px`;
    this.currentX = targetLeft;
  }

  // Reacts to Drag-over (runs towards center/cursor, stands up)
  public reactToDragOver(clientX: number) {
    this.setBusy(true);
    this.setState("walk"); // or custom alert animation in future
    
    const trackRect = this.track.getBoundingClientRect();
    const relativeX = clientX - trackRect.left - 32;
    const trackWidth = this.track.clientWidth || 288;
    const maxLeft = trackWidth - 64;
    
    const targetLeft = Math.max(0, Math.min(maxLeft, relativeX));
    
    // Set direction
    if (targetLeft > this.currentX) {
      this.element.style.transform = "scaleX(1)";
    } else {
      this.element.style.transform = "scaleX(-1)";
    }
    
    this.element.style.left = `${targetLeft}px`;
    this.currentX = targetLeft;
  }

  // Background random actions / wandering logic
  private startWandering() {
    this.stopWandering();
    if (!this.isEnabled || this.isBusy) return;
    
    const scheduleNext = () => {
      if (!this.isEnabled || this.isBusy) return;
      const delay = 4000 + Math.random() * 6000; // 4 to 10s
      this.wanderTimeout = setTimeout(() => {
        this.doRandomWanderAction();
      }, delay);
    };
    
    scheduleNext();
  }

  private stopWandering() {
    if (this.wanderTimeout) {
      clearTimeout(this.wanderTimeout);
      this.wanderTimeout = null;
    }
    if (this.moveInterval) {
      clearInterval(this.moveInterval);
      this.moveInterval = null;
    }
    this.isWandering = false;
  }

  private stopAllActions() {
    this.stopWandering();
    this.isBusy = false;
  }

  private doRandomWanderAction() {
    if (!this.isEnabled || this.isBusy) return;
    
    const rand = Math.random();
    
    if (rand < 0.6) {
      // 1. Walk to a random spot
      const trackWidth = this.track.clientWidth || 288;
      const maxLeft = trackWidth - 64;
      this.targetX = Math.random() * maxLeft;
      
      this.isWandering = true;
      this.setState("walk");
      
      // Face correct direction
      if (this.targetX > this.currentX) {
        this.element.style.transform = "scaleX(1)";
      } else {
        this.element.style.transform = "scaleX(-1)";
      }
      
      // Animate walking
      const step = () => {
        if (!this.isEnabled || this.isBusy) {
          this.stopWandering();
          return;
        }
        
        const dx = this.targetX - this.currentX;
        const speed = 2.0; // px per frame
        
        if (Math.abs(dx) <= speed) {
          this.currentX = this.targetX;
          this.element.style.left = `${this.currentX}px`;
          this.stopWandering();
          
          // Sits back down
          this.setState("idle");
          this.startWandering(); // reschedule
        } else {
          this.currentX += Math.sign(dx) * speed;
          this.element.style.left = `${this.currentX}px`;
          requestAnimationFrame(step);
        }
      };
      
      requestAnimationFrame(step);
      
    } else if (rand < 0.9) {
      // 2. Play roll animation in place
      this.setState("roll");
      setTimeout(() => {
        if (!this.isBusy) {
          this.setState("idle");
          this.startWandering();
        }
      }, 800);
    } else {
      // 3. Just stay idle and wait
      this.setState("idle");
      this.startWandering();
    }
  }
}
