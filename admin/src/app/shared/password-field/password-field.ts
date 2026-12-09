import { Component, computed, input, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { toSignal, toObservable } from '@angular/core/rxjs-interop';
import { startWith, switchMap } from 'rxjs';
import { generatePassword, passwordProblem, passwordScore } from '../../core/utils/password-policy';
import { FIELD_BASE, fieldState } from '../../core/utils/ui';

const SCORE_LABEL = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'];
const SCORE_COLOR = ['bg-gray-200', 'bg-red-500', 'bg-amber-500', 'bg-lime-500', 'bg-green-600'];

// Password input with show/hide, a strength bar and the policy hint. Optional "Generate" (copies it too).
@Component({
  selector: 'app-password-field',
  imports: [ReactiveFormsModule],
  template: `
    <label [for]="inputId()" class="mb-1.5 flex items-center justify-between text-[15px] text-gray-700">
      <span>{{ label() }}</span>
      @if (canGenerate()) {
        <button type="button" (click)="generate()" class="text-[13px] font-medium text-brand-500 hover:underline">Generate strong password</button>
      }
    </label>
    <div class="relative">
      <input
        [id]="inputId()"
        [type]="visible() ? 'text' : 'password'"
        [formControl]="control()"
        [attr.autocomplete]="autocomplete()"
        spellcheck="false"
        class="h-[42px] pr-11 pl-3.5 font-mono"
        [class]="FIELD_BASE + ' ' + fieldState(!!shownError())"
      />
      <button
        type="button"
        (click)="visible.set(!visible())"
        class="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1.5 text-gray-500 hover:bg-gray-100"
        [attr.aria-label]="visible() ? 'Hide password' : 'Show password'"
      >
        @if (visible()) {
          <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.1 6.1C3.6 7.8 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.9-2.1" /></svg>
        } @else {
          <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>
        }
      </button>
    </div>
    @if (showStrength()) {
      <div class="mt-2 flex items-center gap-2">
        <div class="flex flex-1 gap-1">
          @for (i of [1, 2, 3, 4]; track i) {
            <span class="h-1.5 flex-1 rounded-full" [class]="score() >= i ? SCORE_COLOR[score()] : 'bg-gray-200'"></span>
          }
        </div>
        <span class="w-16 text-right text-[12px] text-gray-500">{{ value() ? SCORE_LABEL[score()] : '' }}</span>
      </div>
    }
    @if (shownError(); as e) {
      <p class="mt-1 text-[13px] text-red-600">{{ e }}</p>
    } @else if (showStrength()) {
      <p class="mt-1 text-[12px] text-gray-400">At least 10 characters with upper &amp; lower case letters, a number and a symbol.</p>
    }
  `,
})
export class PasswordField {
  readonly control = input.required<FormControl<string>>();
  readonly label = input('Password');
  readonly inputId = input('password');
  readonly autocomplete = input('new-password');
  readonly showStrength = input(true);
  readonly canGenerate = input(false);
  // For the "can't contain your name / email" rule.
  readonly email = input('');
  readonly name = input('');
  // Server error to show (e.g. wrong current password); policy errors show once the field is touched.
  readonly serverError = input<string | null>(null);
  readonly submitted = input(false);

  protected readonly FIELD_BASE = FIELD_BASE;
  protected readonly fieldState = fieldState;
  protected readonly SCORE_LABEL = SCORE_LABEL;
  protected readonly SCORE_COLOR = SCORE_COLOR;
  protected readonly visible = signal(false);

  protected readonly value = toSignal(
    toObservable(this.control).pipe(switchMap((c) => c.valueChanges.pipe(startWith(c.value)))),
    { initialValue: '' },
  );
  protected readonly score = computed(() => passwordScore(this.value()));

  protected readonly shownError = computed(() => {
    if (this.serverError()) return this.serverError();
    if (!this.showStrength()) return this.submitted() && !this.value() ? 'Password is required' : null;
    const v = this.value();
    if (!v && !this.submitted()) return null;
    return passwordProblem(v, { email: this.email(), name: this.name() });
  });

  protected async generate(): Promise<void> {
    const pw = generatePassword();
    this.control().setValue(pw);
    this.control().markAsDirty();
    this.visible.set(true);
    try {
      await navigator.clipboard.writeText(pw);
    } catch {
      // Clipboard blocked: the password is visible in the field.
    }
  }
}
