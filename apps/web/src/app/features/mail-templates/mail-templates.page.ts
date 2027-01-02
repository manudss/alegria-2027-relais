import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TuiButton } from '@taiga-ui/core';

type Template = { code: string; subject: string; body: string; updatedAt: string | null; customized: boolean };
type Variable = { name: string; description: string };

/**
 * Modeles de courriel : galerie en cartes a gauche, editeur et apercu cote a
 * cote a droite. L'apercu est rendu dans une iframe sans script (sandbox), donc
 * le HTML du modele ne peut rien executer dans la page d'administration.
 */
@Component({
  selector: 'app-mail-templates',
  standalone: true,
  imports: [FormsModule, TuiButton],
  template: `
    <section class="wrap">
      <header>
        <h1>Modèles de courriel</h1>
        <p class="sub">Le message envoyé à un bénévole validé, et le layout commun dans lequel il est inséré.</p>
      </header>

      <div class="grid">
        <nav class="cards" aria-label="Modèles">
          @for (item of templates(); track item.code) {
            <button type="button" class="card" [class.sel]="item.code === code()" (click)="select(item)">
              <b>{{ label(item.code) }}</b>
              <span class="muted">{{ item.subject }}</span>
              <span class="tag" [class.custom]="item.customized">{{ item.customized ? 'modifié' : 'par défaut' }}</span>
            </button>
          }
        </nav>

        <div class="editor">
          <label class="field">
            <span>Sujet</span>
            <input [value]="subject()" (input)="subject.set($any($event.target).value)" maxlength="200" />
          </label>
          <div class="split">
            <label class="field">
              <span>Code HTML</span>
              <textarea spellcheck="false" [value]="body()" (input)="body.set($any($event.target).value)"></textarea>
            </label>
            <div class="field">
              <span>Aperçu</span>
              <iframe class="preview" title="Aperçu du courriel" sandbox="" [srcdoc]="preview()"></iframe>
            </div>
          </div>

          <div class="variables">
            <b>Variables</b>
            @for (v of variables(); track v.name) {
              <button type="button" class="chip" (click)="insert(v.name)" [title]="v.description">{{ '{{' + v.name + '}}' }}</button>
            }
            <span class="muted">Cliquez pour insérer.</span>
          </div>

          @if (message()) { <p class="notice" role="status">{{ message() }}</p> }
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

          <div class="actions">
            <button tuiButton appearance="primary" type="button" [disabled]="busy()" (click)="save()">Enregistrer</button>
            <button tuiButton appearance="outline" type="button" [disabled]="busy()" (click)="sendTest()">Envoyer un essai à mon adresse</button>
            <button tuiButton appearance="flat" type="button" [disabled]="busy()" (click)="reset()">Revenir au modèle d’origine</button>
          </div>
        </div>
      </div>
    </section>
  `,
  styles: [
    `.wrap{padding:1.5rem;display:grid;gap:1rem}`,
    `h1{margin:0;color:var(--allegria-primary);font-size:1.4rem}`,
    `.sub{margin:.25rem 0 0;color:var(--allegria-muted)}`,
    `.grid{display:grid;grid-template-columns:minmax(14rem,18rem) 1fr;gap:1rem;align-items:start}`,
    `.cards{display:grid;gap:.6rem}`,
    `.card{display:grid;gap:.2rem;text-align:left;background:var(--appearance-surface);border:1.5px solid var(--tui-border-normal);border-radius:.9rem;padding:.85rem 1rem;cursor:pointer}`,
    `.card.sel{border-color:var(--allegria-primary);background:#fff8fa}`,
    `.tag{font-size:.7rem;color:var(--allegria-muted)}`,
    `.tag.custom{color:#8a5a00}`,
    `.editor{display:grid;gap:.8rem;background:var(--appearance-surface);border-radius:1rem;padding:1rem}`,
    `.field{display:grid;gap:.35rem;font-size:.85rem}`,
    `.field input,.field textarea{width:100%;border:1px solid var(--tui-border-normal);border-radius:.6rem;padding:.6rem .7rem;font:inherit}`,
    `.field textarea{min-height:20rem;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.8rem;line-height:1.45}`,
    `.split{display:grid;grid-template-columns:1fr 1fr;gap:.8rem}`,
    `.preview{width:100%;min-height:20rem;border:1px solid var(--tui-border-normal);border-radius:.6rem;background:#fff}`,
    `.variables{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center;font-size:.8rem}`,
    `.chip{cursor:pointer;background:#fff4f7;color:#a82748;border:1px solid #f0c2ce;border-radius:.4rem;padding:.15rem .45rem;font:inherit;font-size:.78rem}`,
    `.notice{margin:0;padding:.6rem .8rem;border-radius:.6rem;background:#f0f9f2;color:#245c37;font-size:.85rem}`,
    `.error{margin:0;color:var(--tui-status-negative);font-size:.85rem}`,
    `.actions{display:flex;flex-wrap:wrap;gap:.5rem}`,
    `@media (max-width:60rem){.grid{grid-template-columns:1fr}.split{grid-template-columns:1fr}}`,
  ],
})
export class MailTemplatesPage {
  private readonly http = inject(HttpClient);
  readonly templates = signal<Template[]>([]);
  readonly variables = signal<Variable[]>([]);
  readonly code = signal('volunteer_first_access');
  readonly subject = signal('');
  readonly body = signal('');
  readonly busy = signal(false);
  readonly message = signal('');
  readonly error = signal('');

  readonly preview = computed(() => {
    const layout = this.templates().find((t) => t.code === 'layout');
    const template = this.templates().find((t) => t.code === this.code());
    const layoutBody = layout?.body ?? '';
    const sample: Record<string, string> = {
      prenom: 'Camille',
      nom: 'Durand',
      email: 'camille.durand@example.org',
      lien: 'https://intranet.alegria2027.fr/premiere-connexion?jeton=exemple',
      expiration: '8 janvier 2027',
      organisation: 'Alegria 2027',
    };
    const fill = (text: string) =>
      text.replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (m, name: string) => sample[name] ?? m);
    // L'apercu montre le modele en cours d'edition, pas la version enregistree.
    const body = this.code() === 'layout' ? fill(template?.body ?? '').replace(/\{\{\s*body\s*\}\}/g, '<p>Corps du message…</p>') : fill(this.body());
    return this.code() === 'layout' ? body : fill(layoutBody).replace(/\{\{\s*body\s*\}\}/g, body);
  });

  constructor() {
    this.load();
  }

  label(code: string) {
    return code === 'layout' ? 'Layout global' : 'Première connexion bénévole';
  }

  private load() {
    this.http.get<{ templates: Template[]; variables: Variable[] }>('/api/admin/mail-templates').subscribe({
      next: ({ templates, variables }) => {
        this.templates.set(templates);
        this.variables.set(variables);
        this.select(templates.find((t) => t.code === this.code()) ?? templates[0]);
      },
      error: () => this.error.set('Les modèles sont indisponibles.'),
    });
  }

  select(template?: Template) {
    if (!template) return;
    this.code.set(template.code);
    this.subject.set(template.subject);
    this.body.set(template.body);
    this.message.set('');
    this.error.set('');
  }

  insert(name: string) {
    this.body.set(`${this.body()}{{${name}}}`);
  }

  save() {
    this.busy.set(true);
    this.message.set('');
    this.error.set('');
    this.http.put<Template>(`/api/admin/mail-templates/${this.code()}`, { subject: this.subject(), body: this.body() })
      .subscribe({
        next: (saved) => {
          this.busy.set(false);
          this.templates.update((list) => list.map((t) => (t.code === saved.code ? saved : t)));
          this.message.set('Modèle enregistré.');
        },
        error: ({ error }) => {
          this.busy.set(false);
          this.error.set(error?.message ?? 'L’enregistrement a échoué.');
        },
      });
  }

  reset() {
    this.busy.set(true);
    this.http.post<Template>(`/api/admin/mail-templates/${this.code()}/reset`, {})
      .subscribe({
        next: (fresh) => {
          this.busy.set(false);
          this.templates.update((list) => list.map((t) => (t.code === fresh.code ? fresh : t)));
          this.select(fresh);
          this.message.set('Modèle d’origine rétabli.');
        },
        error: () => { this.busy.set(false); this.error.set('La remise à zéro a échoué.'); },
      });
  }

  sendTest() {
    this.busy.set(true);
    this.message.set('');
    this.error.set('');
    this.http.post<{ sent: boolean; to: string; reason: string | null }>(`/api/admin/mail-templates/${this.code()}/test`, {})
      .subscribe({
        next: (result) => {
          this.busy.set(false);
          if (result.sent) this.message.set(`Essai envoyé à ${result.to}.`);
          else this.error.set(`Envoi impossible : ${result.reason ?? 'réglage du courriel à compléter.'}`);
        },
        error: () => { this.busy.set(false); this.error.set('L’envoi d’essai a échoué.'); },
      });
  }
}
