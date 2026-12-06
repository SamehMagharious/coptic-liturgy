"""Belief tracker: keeps a probability for every part of the liturgy instead of one guess.

Each clip (20 s): the belief moves forward a little (stay, or advance a few parts; tiny
chance of going back), then is re-weighted by how well each part matches what was heard
(likelihood = exp(beta * score)). Silence/chant with no usable text: belief only drifts.
Because it never commits to a single position, a wrong turn can be undone later.
"""
import math


class Tracker:
    def __init__(self, n, p_stay=0.6, k_max=6, decay=0.6, p_back=0.02, beta=12.0, floor=1e-6):
        self.n, self.beta, self.floor = n, beta, floor
        fwd = [decay ** (k - 1) for k in range(1, k_max + 1)]
        z = sum(fwd)
        self.moves = [(0, p_stay), (-1, p_back)] + [(k, (1 - p_stay - p_back) * w / z) for k, w in zip(range(1, k_max + 1), fwd)]
        self.b = [1.0 / n] * n

    def start_at(self, i, spread=0):
        self.b = [self.floor] * self.n
        lo, hi = max(0, i - spread), min(self.n - 1, i + spread)
        for j in range(lo, hi + 1):
            self.b[j] = 1.0
        self._norm()

    def start_between(self, lo, hi):
        self.b = [self.floor] * self.n
        for j in range(max(0, lo), min(self.n - 1, hi) + 1):
            self.b[j] = 1.0
        self._norm()

    def _norm(self):
        z = sum(self.b)
        self.b = [x / z for x in self.b]

    def step(self, scores: dict | None, pos: dict):
        nb = [self.floor] * self.n
        for i, p in enumerate(self.b):
            if p < 1e-9:
                continue
            for d, w in self.moves:
                j = i + d
                if 0 <= j < self.n:
                    nb[j] += p * w
        if scores:
            like = [1.0] * self.n
            for iid, s in scores.items():
                like[pos[iid]] = math.exp(self.beta * s)
            nb = [x * l for x, l in zip(nb, like)]
        self.b = nb
        self._norm()

    def best(self):
        i = max(range(self.n), key=lambda j: self.b[j])
        return i, self.b[i]

    def mass_near(self, i, k=1):
        return sum(self.b[max(0, i - k): i + k + 1])
