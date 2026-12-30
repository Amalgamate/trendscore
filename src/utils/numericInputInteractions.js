// Keep number inputs editable while preventing accidental wheel/arrow steps.
export function preventNumericInputStepping(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.type !== 'number') return;
  if (event.type === 'wheel' && document.activeElement === input) {
    event.preventDefault();
  } else if (event.type === 'keydown' && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault();
  }
}

export function installNumericInputInteractions() {
  document.addEventListener('wheel', preventNumericInputStepping, { passive: false, capture: true });
  document.addEventListener('keydown', preventNumericInputStepping, true);
  return () => {
    document.removeEventListener('wheel', preventNumericInputStepping, true);
    document.removeEventListener('keydown', preventNumericInputStepping, true);
  };
}
