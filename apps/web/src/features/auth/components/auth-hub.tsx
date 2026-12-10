import { assembly, CENTER, HUB_RADIUS, NODE_RADIUS, NODES, STROKE } from "@/components/hub-graph/shared";
import { cn } from "@/lib/utils";
import { motion, useReducedMotion } from "motion/react";

/** Node indexes clockwise from the top, the order they light up in. */
const LIGHT_ORDER = [6, 7, 0, 1, 2, 3, 4, 5];

/**
 * The Snipet mark beside the account forms. It assembles once on load, then its
 * nodes light up as the form is filled: `progress` is the share lit, 0 to 1.
 * Decorative, so hidden from screen readers; with reduced motion it changes without moving.
 */
export function AuthHub({ progress, className }: { progress: number; className?: string }) {
  const isReduced = useReducedMotion() ?? false;
  const litCount = Math.round(progress * NODES.length);

  return (
    <motion.svg
      viewBox="12 12 198 198"
      fill="none"
      aria-hidden
      className={cn("text-foreground shrink-0 overflow-visible", className)}
      initial={isReduced ? false : "hidden"}
      animate="shown"
    >
      {NODES.map((node) => (
        <motion.line
          key={node.index}
          x1={CENTER}
          y1={CENTER}
          x2={node.x}
          y2={node.y}
          stroke="currentColor"
          strokeWidth={STROKE}
          variants={assembly.spoke}
          custom={node.index}
        />
      ))}
      {NODES.map((node) => (
        <motion.circle
          key={node.index}
          cx={node.x}
          cy={node.y}
          r={NODE_RADIUS}
          fill="currentColor"
          variants={assembly.node}
          custom={node.index}
        />
      ))}
      {LIGHT_ORDER.map((nodeIndex, order) => (
        <motion.circle
          key={nodeIndex}
          cx={NODES[nodeIndex].x}
          cy={NODES[nodeIndex].y}
          r={NODE_RADIUS - STROKE}
          className="fill-primary"
          initial={{ scale: 0 }}
          animate={{ scale: order < litCount ? 1 : 0 }}
          transition={
            isReduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 22, delay: (order % 4) * 0.04 }
          }
        />
      ))}
      <motion.circle cx={CENTER} cy={CENTER} r={HUB_RADIUS} fill="currentColor" variants={assembly.hub} />
    </motion.svg>
  );
}
