/** Damped spring toward `target`. Sub-stepped so 60Hz and 120Hz screens feel the same. */
export class Spring {
  x = 0
  v = 0
  target = 0
  k: number
  c: number

  constructor(k: number, c: number) {
    this.k = k
    this.c = c
  }

  step(dt: number): number {
    const n = Math.ceil(dt / 0.004)
    const h = dt / n
    for (let i = 0; i < n; i++) {
      this.v += (this.k * (this.target - this.x) - this.c * this.v) * h
      this.x += this.v * h
    }
    return this.x
  }
}
