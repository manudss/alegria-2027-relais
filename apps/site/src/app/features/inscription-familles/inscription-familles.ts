import {
  ChangeDetectionStrategy,
  Injector,
  afterNextRender,
  Component,
  ElementRef,
  OnInit,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  form,
  required,
  email,
  maxLength,
  min,
  max,
  validate,
  requiredError,
  submit,
  FormField,
} from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { SHARED_IMPORTS } from '../../shared/shared-imports';
import { SeoService } from '../../core/seo/seo.service';
import { eventConfig } from '../../core/config/event.config';
import { familyJourneySteps } from '../../core/content/participation.content';
import { RegistrationApiService } from '../../core/api/registration-api.service';
import { faqCategories } from '../../core/content/faq.content';
import { InsertHero } from '../../shared/components/insert-hero/insert-hero';
import { RevealOnScroll } from '../../shared/directives/reveal-on-scroll';
import { HostCapacity, HostPlan, mergeConstraints } from './host-capacity';
import { AddressMap, MapPoint } from './address-map';

/** Qui agit à chaque étape du chemin d'un accueil, et la couleur de sa pastille. */
const PATH_ACTORS = [
  { who: 'Vous', color: '#ffffff', fg: '#1f1420' },
  { who: 'Ensemble', color: '#eda300', fg: '#1f1420' },
  { who: 'La coordination', color: '#b8203a', fg: '#ffffff' },
  { who: 'La coordination', color: '#1f1420', fg: '#fff4e2' },
  { who: 'Vous', color: '#ffffff', fg: '#1f1420' },
];

@Component({
  selector: 'app-inscription-familles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SHARED_IMPORTS, FormField, InsertHero, RevealOnScroll, HostCapacity, AddressMap],
  templateUrl: './inscription-familles.html',
  styles: `
    .fam-art {
      display: block;
      width: 100%;
      max-width: 44rem;
      height: auto;
      margin: clamp(2rem, 4vw, 3rem) auto 0;
      border: 3px solid var(--j-ink);
      border-radius: 2rem;
      box-shadow: 10px 10px 0 var(--j-raspberry);
    }
    .fam-path__wrap {
      position: relative;
    }
    .fam-roles {
      display: flex;
      flex-wrap: wrap;
      gap: 1.5rem;
      align-items: center;
      justify-content: center;
    }
    .fam-roles > .jp-card {
      flex: 1 1 22rem;
      max-width: 34rem;
    }
    .fam-roles__arrow {
      flex: none;
      width: 4rem;
      fill: none;
      stroke: var(--j-raspberry);
      stroke-width: 4;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .fam-roles__list {
      margin: 0.5rem 0 0;
      padding-left: 1.2rem;
      line-height: 1.55;
    }
    .fam-roles__list li + li {
      margin-top: 0.4rem;
    }
    .fam-faq {
      max-width: 60rem;
    }
    .form-grid {
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
    }
    .form-field,
    .form-fieldset {
      min-width: 0;
    }
    .form-control {
      min-width: 0;
      max-width: 100%;
      border-color: var(--color-text-muted);
    }
    .form-legend,
    .form-error {
      color: var(--color-text);
    }
    a {
      color: inherit;
      text-decoration: underline;
    }
    :focus-visible {
      outline: 3px solid currentColor;
      outline-offset: 3px;
    }
    .form-error-link {
      font: inherit;
      color: inherit;
      background: transparent;
      border: 0;
      min-height: 44px;
      text-align: left;
      text-decoration: underline;
      cursor: pointer;
    }
    [tabindex='-1'],
    .form-control {
      scroll-margin-top: 8rem;
    }
  `,
})
export class InscriptionFamilles implements OnInit {
  private readonly seo = inject(SeoService);
  private readonly registrationApi = inject(RegistrationApiService);
  private readonly injector = inject(Injector);
  private readonly errorSummary = viewChild<ElementRef<HTMLElement>>('errorSummary');
  private readonly confirmation = viewChild<ElementRef<HTMLElement>>('confirmation');

  protected readonly event = eventConfig;
  /** Le chemin d'un accueil : les étapes du parcours, puis l'arrivée des jeunes. */
  protected readonly path = [
    ...familyJourneySteps.map((step, i) => ({ ...step, ...PATH_ACTORS[i] })),
    {
      title: 'Les jeunes arrivent',
      description: 'Quatre jours de rassemblement, et une maison où se reposer le soir.',
      who: 'Tous',
      color: '#e3314d',
      fg: '#ffffff',
    },
  ];
  protected readonly faq =
    faqCategories.find((category) => category.id === 'familles-accueil')?.items ?? [];
  protected readonly contactEmail = eventConfig.contacts.families;
  protected readonly submitting = signal(false);
  protected readonly submitError = signal('');
  protected readonly submitted = signal(false);
  protected readonly attempted = signal(false);

  protected readonly model = signal({
    familyName: '',
    phone: '',
    email: '',
    address: '',
    postalCode: '',
    city: '',
    maxCapacity: Number.NaN,
    maxUnder18: Number.NaN,
    maxAnimators: Number.NaN,
    parish: '',
    constraints: '',
    notes: '',
    consent: false,
    honeypot: '',
  });

  /** Point exact de l'hébergement, placé sur la carte (facultatif). */
  protected readonly point = signal<MapPoint | null>(null);

  protected readonly registrationForm = form(this.model, (p) => {
    for (const [path, limit] of [
      [p.familyName, 160],
      [p.phone, 40],
      [p.email, 255],
      [p.address, 255],
      [p.postalCode, 20],
      [p.city, 120],
    ] as const) {
      required(path, { message: 'Veuillez renseigner ce champ.' });
      validate(path, ({ value }) =>
        value().trim() ? undefined : requiredError({ message: 'Veuillez renseigner ce champ.' }),
      );
      maxLength(path, limit, { message: `Saisissez au maximum ${limit} caractères.` });
    }
    email(p.email, { message: 'Saisissez une adresse e-mail valide, par exemple nom@exemple.fr.' });
    for (const path of [p.maxCapacity, p.maxUnder18, p.maxAnimators]) {
      validate(path, ({ value }) => {
        const count = value();
        if (path === p.maxAnimators && Number.isNaN(count)) return undefined;
        return Number.isInteger(count)
          ? undefined
          : { kind: 'integer', message: 'Saisissez un nombre entier.' };
      });
    }
    required(p.maxCapacity, { message: 'Indiquez votre capacité totale.' });
    required(p.maxUnder18, { message: 'Indiquez le nombre maximal de mineurs (0 si aucun).' });
    min(p.maxCapacity, 1, { message: 'La capacité totale doit être au moins égale à 1.' });
    max(p.maxCapacity, 2147483647, { message: 'La capacité totale est trop élevée.' });
    for (const path of [p.maxUnder18, p.maxAnimators]) {
      min(path, 0, { message: 'Saisissez un nombre supérieur ou égal à 0.' });
      max(path, ({ valueOf }) => valueOf(p.maxCapacity), {
        message: 'Ce nombre ne peut pas dépasser la capacité totale.',
      });
    }
    maxLength(p.parish, 120, { message: 'Saisissez au maximum 120 caractères.' });
    maxLength(p.notes, 2000, { message: 'Saisissez au maximum 2 000 caractères.' });
    validate(p.constraints, ({ value }) => {
      const lines = this.constraintLines(value());
      return lines.length > 20 || lines.some((line) => line.length > 255)
        ? {
            kind: 'constraints',
            message: 'Indiquez au maximum 20 contraintes de 255 caractères chacune, une par ligne.',
          }
        : undefined;
    });
    required(p.consent, { message: 'Votre accord est nécessaire pour envoyer la proposition.' });
    validate(p.consent, ({ value }) =>
      value()
        ? undefined
        : requiredError({ message: 'Votre accord est nécessaire pour envoyer la proposition.' }),
    );
  });

  protected readonly errorFields = [
    {
      label: 'Nom de la famille ou de la personne référente',
      field: this.registrationForm.familyName,
    },
    { label: 'Téléphone', field: this.registrationForm.phone },
    { label: 'E-mail', field: this.registrationForm.email },
    { label: 'Adresse', field: this.registrationForm.address },
    { label: 'Code postal', field: this.registrationForm.postalCode },
    { label: 'Ville', field: this.registrationForm.city },
    { label: 'Capacité totale', field: this.registrationForm.maxCapacity },
    { label: 'Nombre maximal de mineurs', field: this.registrationForm.maxUnder18 },
    { label: 'Nombre maximal d’animateurs', field: this.registrationForm.maxAnimators },
    { label: 'Paroisse', field: this.registrationForm.parish },
    { label: 'Contraintes', field: this.registrationForm.constraints },
    { label: 'Remarques', field: this.registrationForm.notes },
    { label: 'Accord pour transmettre la proposition', field: this.registrationForm.consent },
  ];

  private constraintLines(value: string): string[] {
    return value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  ngOnInit(): void {
    this.seo.apply({
      title: 'Devenir famille d’accueil',
      description:
        'Proposez d’accueillir des jeunes pendant Alegria 2027. Renseignez vos coordonnées et vos possibilités d’hébergement pour la coordination.',
      canonicalPath: '/inscription/familles',
    });
  }

  async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.submitting() || this.submitted()) return;
    this.attempted.set(true);
    this.submitError.set('');
    await submit(this.registrationForm, async () => {
      this.submitting.set(true);
      const m = this.model();
      try {
        await firstValueFrom(
          this.registrationApi.submitHostFamilyRegistration({
            familyName: m.familyName.trim(),
            phone: m.phone.trim(),
            email: m.email.trim(),
            address: m.address.trim(),
            postalCode: m.postalCode.trim(),
            city: m.city.trim(),
            maxCapacity: m.maxCapacity,
            maxUnder18: m.maxUnder18,
            maxAnimators: Number.isNaN(m.maxAnimators) ? undefined : m.maxAnimators,
            parish: m.parish.trim() || undefined,
            constraints: this.constraintLines(m.constraints),
            notes: m.notes.trim() || undefined,
            latitude: this.point()?.latitude,
            longitude: this.point()?.longitude,
            honeypot: m.honeypot || undefined,
          }),
        );
        this.submitted.set(true);
      } catch (error) {
        this.submitError.set(
          error instanceof HttpErrorResponse && error.status === 429
            ? 'Trop de demandes ont été envoyées. Patientez dix minutes avant de réessayer.'
            : 'Votre proposition n’a pas pu être envoyée. Vos informations sont conservées dans le formulaire. Réessayez ou contactez l’organisation.',
        );
      } finally {
        this.submitting.set(false);
      }
    });
    afterNextRender(
      () => {
        if (this.submitted()) this.confirmation()?.nativeElement.focus();
        else if (this.registrationForm().invalid() || this.submitError())
          this.errorSummary()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  /**
   * Reporte le plan de la maison : capacité totale, animateurs (au moins un, puis un pour trois
   * jeunes), jeunes mineurs, et le détail des chambres dans les contraintes d'accueil.
   */
  protected applyCapacity(plan: HostPlan): void {
    this.model.update((m) => ({
      ...m,
      maxCapacity: plan.capacity,
      maxUnder18: plan.youths,
      maxAnimators: plan.animators,
      constraints: mergeConstraints(m.constraints, plan.lines),
    }));
  }
}
