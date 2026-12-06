interface ModalEntry {
  id: symbol;
  close: () => void;
}

interface InertSnapshot {
  element: HTMLElement;
  hadInert: boolean;
  prevAriaHidden: string | null;
}

const modalStack: ModalEntry[] = [];
let inertSnapshots: InertSnapshot[] = [];
let prevBodyOverflow: string | null = null;
let backgroundLocked = false;

function lockBackground(): void {
  if (backgroundLocked || typeof document === 'undefined') {
    return;
  }
  backgroundLocked = true;
  prevBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';

  const root = document.getElementById('root');
  const targets: HTMLElement[] = root
    ? [root]
    : Array.from(document.body.children).filter(
        (child): child is HTMLElement =>
          child instanceof HTMLElement &&
          child.getAttribute('data-aiznima-overlay') !== 'true',
      );

  inertSnapshots = targets.map((element) => {
    const hadInert = element.hasAttribute('inert');
    const prevAriaHidden = element.getAttribute('aria-hidden');
    element.setAttribute('inert', '');
    element.setAttribute('aria-hidden', 'true');
    return { element, hadInert, prevAriaHidden };
  });
}

function unlockBackground(): void {
  if (!backgroundLocked || typeof document === 'undefined') {
    return;
  }
  backgroundLocked = false;
  document.body.style.overflow = prevBodyOverflow ?? '';
  prevBodyOverflow = null;

  for (const snapshot of inertSnapshots) {
    if (!snapshot.hadInert) {
      snapshot.element.removeAttribute('inert');
    }
    if (snapshot.prevAriaHidden === null) {
      snapshot.element.removeAttribute('aria-hidden');
    } else {
      snapshot.element.setAttribute('aria-hidden', snapshot.prevAriaHidden);
    }
  }
  inertSnapshots = [];
}

export function pushModal(close: () => void): { id: symbol; remove: () => void } {
  const id = Symbol('modal');
  modalStack.push({ id, close });
  lockBackground();

  return {
    id,
    remove: () => {
      const idx = modalStack.findIndex((entry) => entry.id === id);
      if (idx >= 0) {
        modalStack.splice(idx, 1);
      }
      if (modalStack.length === 0) {
        unlockBackground();
      }
    },
  };
}

export function isTopModal(id: symbol): boolean {
  const top = modalStack[modalStack.length - 1];
  return top?.id === id;
}

export function closeTopModal(): boolean {
  const top = modalStack[modalStack.length - 1];
  if (!top) {
    return false;
  }
  top.close();
  return true;
}

export function getOpenModalCount(): number {
  return modalStack.length;
}
