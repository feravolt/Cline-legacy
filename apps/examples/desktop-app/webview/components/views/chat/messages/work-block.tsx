"use client";

import {
	WorkActivity,
	WorkActivityContent,
	WorkActivityTrigger,
} from "@cline/ui/components/agent-chat";
import { memo, type ReactNode, useState } from "react";

/**
 * Collapsed summary row for a finished run's working rows. Expanding re-shows
 * the run's normal chat rows (tool calls, thinking traces, narration) under
 * the shared disclosure rail. Collapse state lives in the ui primitive, so
 * keying this block by the work item's stable id preserves it across renders.
 */
export const WorkBlock = memo(function WorkBlock({
	durationMilliseconds,
	toolCallCount,
	renderRows,
}: {
	durationMilliseconds?: number;
	toolCallCount: number;
	renderRows: () => ReactNode;
}) {
	const [open, setOpen] = useState(false);
	return (
		<WorkActivity open={open} onOpenChange={setOpen}>
			<WorkActivityTrigger
				durationMilliseconds={durationMilliseconds}
				toolCallCount={toolCallCount}
			/>
			<WorkActivityContent>{open ? renderRows() : null}</WorkActivityContent>
		</WorkActivity>
	);
});
