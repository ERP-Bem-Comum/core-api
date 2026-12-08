import * as z from 'zod/v4';

import { uuidV4 } from '#src/shared/http/uuid-schema.ts';

export const approverItemSchema = z.object({
  id: uuidV4(),
  name: z.string().nullable(),
});

export const approversResponseSchema = z.object({
  items: z.array(approverItemSchema),
});

export type ApproversResponseDto = z.infer<typeof approversResponseSchema>;
