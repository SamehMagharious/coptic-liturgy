/* Local CTC alignment ("spotting") of a clip's emissions against a long token sequence.
 * em: T x V log-probs (col 0 = blank); tok: S tokens (1..V-1).
 * Frame cost of a state = logp(label) - max_k logp(k)   (<= 0: how much worse than free decoding).
 * Bonus delta each time the path ENTERS a letter state (one per letter matched, however long it is held).
 * A path may start fresh (score 0) at any state/frame; out[k] = best score of a path ending on token k
 * (its letter state or the blank after it). */
#include <stdlib.h>
#include <float.h>
void spot(const float *em, int T, int V, const int *tok, int S, float delta, float *out) {
  int J = 2 * S + 1;
  float *prev = malloc(sizeof(float) * J), *cur = malloc(sizeof(float) * J), *best = malloc(sizeof(float) * J);
  for (int j = 0; j < J; j++) { prev[j] = -FLT_MAX; best[j] = -FLT_MAX; }
  for (int t = 0; t < T; t++) {
    const float *e = em + (size_t)t * V;
    float mx = e[0];
    for (int v = 1; v < V; v++) if (e[v] > mx) mx = e[v];
    float eb = e[0] - mx;
    for (int j = 0; j < J; j++) {
      float v;
      if (j & 1) {
        int k = j >> 1;
        float enter = 0.0f; /* fresh start */
        if (prev[j - 1] > enter) enter = prev[j - 1];
        if (j >= 3 && tok[k] != tok[k - 1] && prev[j - 2] > enter) enter = prev[j - 2];
        enter += delta;
        v = prev[j] > enter ? prev[j] : enter;
        v += e[tok[k]] - mx;
      } else {
        float m = 0.0f;
        if (prev[j] > m) m = prev[j];
        if (j >= 1 && prev[j - 1] > m) m = prev[j - 1];
        v = m + eb;
      }
      cur[j] = v;
      if (v > best[j]) best[j] = v;
    }
    float *tmp = prev; prev = cur; cur = tmp;
  }
  for (int k = 0; k < S; k++) { float a = best[2 * k + 1], b = best[2 * k + 2]; out[k] = a > b ? a : b; }
  free(prev); free(cur); free(best);
}
