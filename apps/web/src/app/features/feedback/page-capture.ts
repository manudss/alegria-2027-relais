/**
 * Capture de la page, sans dépendance : le panneau de signalement joint une image de ce que la
 * personne voit, sans photographier son navigateur.
 *
 * Trois limites assumées, dites dans le panneau :
 * - c'est une reconstitution du DOM, pas une photo : la mise en forme peut différer légèrement,
 *   et un contenu venu d'un autre site (une visio intégrée, une carte) n'en sort pas ;
 * - aucun fichier extérieur n'est chargé dans l'image : les images deviennent des blocs neutres,
 *   donc rien ne peut être lu depuis un autre domaine ni laisser le canevas « contaminé » ;
 * - le bouton et le panneau du module sont retirés de la copie : ils ne figurent jamais sur la
 *   capture.
 */

export type CaptureResult = { dataUrl: string; width: number; height: number };

export type CaptureOptions = {
  /** Pages santé et familles : le contenu est remplacé par une mention, pas photographié. */
  maskContent?: boolean;
  maxWidth?: number;
  quality?: number;
};

/**
 * Propriétés recopiées telles quelles : assez pour retrouver la page, jamais tout le CSSOM.
 *
 * L'image est dessinée dans un SVG : la feuille de style de l'application ne s'y applique pas, donc
 * une propriété absente de cette liste est perdue et la copie se met en page autrement. C'est ce qui
 * faisait « capture de la taille d'un mobile, mise en page d'ordinateur » : sans `box-sizing`, chaque
 * élément complétait sa largeur par ses marges intérieures et débordait de l'écran.
 */
export const INLINE_PROPERTIES = [
  'box-sizing',
  'color',
  'background-color',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'border-top-style',
  'border-right-style',
  'border-bottom-style',
  'border-left-style',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-left-radius',
  'border-bottom-right-radius',
  'box-shadow',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-decoration-line',
  'text-transform',
  'white-space',
  'display',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'flex-direction',
  'flex-wrap',
  'flex-grow',
  'flex-shrink',
  'align-items',
  'justify-content',
  'gap',
  'grid-template-columns',
  'grid-template-rows',
  'grid-auto-flow',
  'grid-column',
  'grid-row',
  'flex-basis',
  'align-self',
  'align-content',
  'justify-self',
  'order',
  'row-gap',
  'column-gap',
  'inset',
  'overflow',
  'overflow-x',
  'overflow-y',
  'opacity',
  'vertical-align',
  'list-style-type',
  'list-style-position',
  'text-overflow',
  'word-break',
  'overflow-wrap',
  'border-collapse',
  'border-spacing',
  'table-layout',
  'aspect-ratio',
  'z-index',
];

const SENSITIVE_SELECTOR = '[data-feedback-mask], .sensitive, [data-sensitive]';
const MEDIA_SELECTOR = 'img, video, iframe, canvas, object, embed, svg, picture';
const FIELD_SELECTOR = 'input, textarea, select';

const styleOf = (element: Element, property: string): string => {
  const view = element.ownerDocument?.defaultView;
  if (!view) return '';
  return view.getComputedStyle(element as HTMLElement).getPropertyValue(property);
};

function inlineStyles(original: Element, copy: Element): void {
  const declarations: string[] = [];
  for (const property of INLINE_PROPERTIES) {
    const value = styleOf(original, property);
    if (value) declarations.push(`${property}:${value}`);
  }
  // Aucune image de fond : elle chargerait une ressource extérieure dans l'image.
  declarations.push('background-image:none');
  copy.setAttribute('style', declarations.join(';'));
}

const placeholder = (doc: Document, label: string): HTMLElement => {
  const box = doc.createElement('div');
  box.setAttribute(
    'style',
    'border:1px dashed #b9b4ad;border-radius:6px;padding:8px;color:#7a736c;font:12px sans-serif',
  );
  box.textContent = label;
  return box;
};

/**
 * Copie de la page prête à être dessinée : styles figés, champs masqués, médias remplacés,
 * bouton et panneau du module retirés.
 */
export function cloneForCapture(root: HTMLElement, options: CaptureOptions = {}): HTMLElement {
  const copy = root.cloneNode(true) as HTMLElement;
  const originals: Element[] = [root, ...Array.from(root.querySelectorAll('*'))];
  const copies: Element[] = [copy, ...Array.from(copy.querySelectorAll('*'))];
  for (let index = 0; index < originals.length && index < copies.length; index++)
    inlineStyles(originals[index], copies[index]);

  // Le module ne se photographie pas lui-même.
  for (const node of Array.from(copy.querySelectorAll('[data-feedback-ui]'))) node.remove();

  for (const node of Array.from(copy.querySelectorAll(MEDIA_SELECTOR))) {
    const alt = node.getAttribute('alt') || node.getAttribute('title') || '';
    node.replaceWith(placeholder(copy.ownerDocument, alt ? `Image : ${alt}` : 'Image'));
  }

  // Aucun champ ne part en image : ni une adresse, ni un nom, ni un mot de passe.
  for (const node of Array.from(copy.querySelectorAll(FIELD_SELECTOR))) {
    const field = placeholder(copy.ownerDocument, '•••');
    field.setAttribute(
      'style',
      'border:1px solid #d6d1c9;border-radius:4px;padding:4px;color:#7a736c',
    );
    node.replaceWith(field);
  }

  for (const node of Array.from(copy.querySelectorAll(SENSITIVE_SELECTOR))) {
    node.textContent = '•••';
  }

  if (options.maskContent) {
    const content = copy.querySelector('.allegria-content') ?? copy.querySelector('main') ?? copy;
    const notice = placeholder(
      copy.ownerDocument,
      'Contenu masqué : cette page porte des données de santé ou de famille.',
    );
    content.replaceChildren(notice);
  }

  // Ni identifiants, ni adresses : la copie ne sert qu'à être dessinée.
  for (const node of Array.from(copy.querySelectorAll('*'))) {
    for (const attribute of [
      'id',
      'name',
      'for',
      'href',
      'src',
      'srcset',
      'action',
      'value',
      'onclick',
    ])
      node.removeAttribute(attribute);
  }
  copy.removeAttribute('id');
  return copy;
}

/**
 * Taille de la capture : la largeur que la personne voit, jamais la largeur débordante de la
 * page. Un tableau large ou un panneau hors écran gonflent `scrollWidth` ; sans cette borne, la
 * copie se dessine en mise en page d'ordinateur alors que la personne est sur son téléphone.
 */
export function captureDimensions(input: {
  scrollWidth: number;
  innerWidth: number;
  scrollHeight: number;
  clientHeight: number;
}): { width: number; height: number } {
  const visible = Math.round(input.innerWidth || input.scrollWidth || 0);
  const width = Math.max(1, Math.min(input.scrollWidth || visible, visible || 1));
  const height = Math.max(1, input.scrollHeight || input.clientHeight || 0);
  return { width, height };
}

/** Dessine la copie dans un canevas et rend un JPEG réduit, sous la limite d'envoi. */
export async function capturePage(
  root: HTMLElement,
  options: CaptureOptions = {},
): Promise<CaptureResult | null> {
  try {
    const { width, height } = captureDimensions({
      scrollWidth: root.scrollWidth,
      innerWidth: window.innerWidth,
      scrollHeight: root.scrollHeight,
      clientHeight: root.clientHeight,
    });
    if (!width || !height) return null;
    const copy = cloneForCapture(root, options);
    // La copie se dessine à la largeur de l'écran : les règles de mise en page (media queries)
    // s'appliquent alors comme sur l'appareil, et rien ne dépasse.
    copy.style.width = `${width}px`;
    copy.style.overflow = 'hidden';
    const serialized = new XMLSerializer().serializeToString(copy);
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      `<foreignObject width="100%" height="100%">${serialized}</foreignObject></svg>`;
    const source = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('capture illisible'));
      image.src = source;
    });

    const maxWidth = options.maxWidth ?? 1280;
    const scale = Math.min(1, maxWidth / width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return {
      dataUrl: canvas.toDataURL('image/jpeg', options.quality ?? 0.8),
      width: canvas.width,
      height: canvas.height,
    };
  } catch {
    // Une capture impossible ne doit pas empêcher de signaler : le panneau continue sans image.
    return null;
  }
}

/** Vraie capture du navigateur : possible sur ordinateur, jamais sur Chrome Android. */
export function screenCaptureAvailable(): boolean {
  const media = navigator.mediaDevices as MediaDevices | undefined;
  if (!media?.getDisplayMedia) return false;
  return !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/**
 * Capture d'écran réelle, avec l'autorisation du navigateur, en plus de la capture automatique.
 * Elle demande le choix d'un écran ou d'un onglet à chaque fois : rien n'est pris en silence.
 */
export async function captureScreen(quality = 0.8): Promise<CaptureResult | null> {
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    try {
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((resolve) => setTimeout(resolve, 200));
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!width || !height) return null;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) return null;
      context.drawImage(video, 0, 0, width, height);
      return { dataUrl: canvas.toDataURL('image/jpeg', quality), width, height };
    } finally {
      for (const track of stream.getTracks()) track.stop();
    }
  } catch {
    return null;
  }
}
