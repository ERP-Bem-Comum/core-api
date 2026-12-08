# Memory Index

- [last-resort stack trace](feedback_last_resort_stack_trace.md) — `String(cause)` perde o stack; usar `cause instanceof Error ? cause.stack : String(cause)`; o conserto NÃO está aplicado em `last-resort.ts`
