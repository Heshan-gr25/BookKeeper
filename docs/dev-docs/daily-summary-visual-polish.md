# Compact daily cash workspace

## Revised design plan

The oversized balance hero and full-width opening record were rejected. Replace them with a compact workspace, retaining all cash calculations and permissions.

Palette: ink #16261e, muted #61756a, green #056b4b, pale mint #edf7f1, border #e4ebe7, white #ffffff. Retain the workspace font with 20px tabular balance figures and 14px section headings. Align content left within the workspace width. Keep spacing at 16?20px and corners at 8?12px.

```text
Daily summary                                      Business date
Opening status / posted transactions                  Day status
[ Opening | Received | Paid | Expected drawer | Petty cash ]
[ Opening amount, note, details ] [ Closing count and action ]
[ Recent closes / compact empty state                     ]
```

Expected drawer receives a restrained mint background rather than a large dark hero. All balances share a single row so amounts can be compared without scrolling. Opening and closing are separate work panels, without forced matching heights or bottom-anchored actions. History uses a short empty row until records exist. On mobile the balance row wraps, work panels stack, and monetary values can wrap rather than overflow.

## Review against the brief

The initial green hero exaggerated the balance and created excessive vertical space. This revision removes that treatment, the duplicate receipt/payment footer, and the large empty history box. The status line is unboxed. The closing action stays beside its tolerance guidance. Financial behavior and review restrictions remain unchanged.

Type checking passed. Run focused lint and the existing frontend suite, then rebuild the Docker stack and confirm the page responds. Visual browser access was unavailable in prior attempts; do not claim screenshot verification.
