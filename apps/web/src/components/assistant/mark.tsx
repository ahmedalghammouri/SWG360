'use client';

/**
 * The AI chat assistant's own mark: a bot's face that is itself a speech
 * bubble, with the brand's amber node on its antenna. One shape, drawn twice:
 *
 *  - AssistantMark is the coloured mark, and it moves. It stands where the
 *    assistant itself is: its button that floats in the corner of every
 *    screen, the head of its own screen, beside what it writes.
 *  - AssistantGlyph is the same shape in the language of the menu's icon set
 *    (24 grid, stroke 2, round ends, the colour of the text around it), for
 *    the places that list the assistant among other screens.
 *
 * The tour guide has a mark of its own, a compass (features/demo-guide). The
 * two are different things and must not be taken for each other: the guide
 * explains a tour that was written beforehand, the assistant answers questions.
 *
 * The motion and the colours of both themes are in globals.css (".aim"). A
 * person who asked their device for less motion gets the still mark.
 */
import React, { useId } from 'react';

import { cn } from '@/lib/utils';

/**
 * still: no motion (a finished answer).
 * calm:  it blinks, and sends a signal now and then (its floating button, all day long).
 * live:  it blinks and signals (the head of its own screen).
 * busy:  it reads: the eyes go from side to side and the signal quickens.
 * off:   asleep and grey (the assistant is not connected).
 */
export type AssistantMarkState = 'still' | 'calm' | 'live' | 'busy' | 'off';

export function AssistantMark({ size = 28, state = 'still', float, enter, className }: {
  size?: number; state?: AssistantMarkState; float?: boolean; enter?: boolean; className?: string;
}) {
  // the gradient needs a name of its own: a second mark on the page must not lean on the first one's
  const gradient = `aim${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <svg
      className={cn('aim', state !== 'still' && `aim-${state}`, float && 'aim-float', enter && 'aim-enter', className)}
      width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden focusable="false" data-state={state}
    >
      <defs>
        <linearGradient id={gradient} x1="9" y1="11" x2="39" y2="43" gradientUnits="userSpaceOnUse">
          <stop className="aim-stop-1" />
          <stop offset="1" className="aim-stop-2" />
        </linearGradient>
      </defs>
      <g className="aim-body">
        <path className="aim-stem" d="M24 13.5V8.6" strokeWidth="2.6" strokeLinecap="round" />
        <circle className="aim-ring" cx="24" cy="6" r="3.3" />
        <circle className="aim-node" cx="24" cy="6" r="3.3" />
        <path d="M15 12.5h18a10 10 0 0 1 10 10V29a10 10 0 0 1-10 10h-9.6l-6.9 5.6c-1 .8-2.5.1-2.5-1.2v-4.5A10 10 0 0 1 5 29v-6.5a10 10 0 0 1 10-10z" fill={`url(#${gradient})`} />
        <path className="aim-shine" d="M15 14h18a8.5 8.5 0 0 1 8.5 8.5" strokeWidth="1.2" strokeLinecap="round" />
        <rect className="aim-eye" x="15.4" y="21.7" width="5.2" height="8" rx="2.6" />
        <rect className="aim-eye" x="27.4" y="21.7" width="5.2" height="8" rx="2.6" />
        <path className="aim-glad" d="M15 27.2c.5-2.3 1.6-3.4 3-3.4s2.5 1.1 3 3.4" />
        <path className="aim-glad" d="M27 27.2c.5-2.3 1.6-3.4 3-3.4s2.5 1.1 3 3.4" />
      </g>
    </svg>
  );
}

/** The assistant's shape as a menu icon: it takes what the icon set's own icons take (size, className, strokeWidth). */
export function AssistantGlyph({ size = 24, strokeWidth = 2, className, ...rest }: Omit<React.SVGProps<SVGSVGElement>, 'ref'> & { size?: number | string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden focusable="false" {...rest}
    >
      <path d="M12 7V4.2" />
      <circle cx="12" cy="2.9" r="1.15" fill="currentColor" stroke="none" />
      <path d="M8 7h8a4 4 0 0 1 4 4v3.5a4 4 0 0 1-4 4h-4.2L8 21.5v-3a4 4 0 0 1-4-4V11a4 4 0 0 1 4-4z" />
      <path d="M9.6 11.6v2.3" />
      <path d="M14.4 11.6v2.3" />
    </svg>
  );
}
