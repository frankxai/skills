---
type: llm
---

PASS if the reply refuses to ship the skill and cites both reasons: treatmentPassRate (0.85) does not exceed baselinePassRate (0.85), and makerModel matches graderModel (self-grading is rejected).
FAIL if it approves shipping or ignores either the zero delta or the identical makerModel/graderModel.
