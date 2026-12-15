import {
  AfterViewChecked,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  inject,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ChatService } from "../core/chat.service";
import { AppStore } from "../core/app.store";
import { ApiService } from "../core/api.service";
import { ToastService } from "../core/toast.service";
import { IconComponent } from "../shared/icon.component";
import { MarkdownPipe } from "../shared/markdown.pipe";
import type { Attachment, Message, ProviderInfo } from "../core/models";

interface PendingAttachment extends Attachment {
  id: string;
}

@Component({
  selector: "app-chat-page",
  standalone: true,
  imports: [FormsModule, IconComponent, MarkdownPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="chat-wrap">
      <div class="chat-scroll" #scroll (scroll)="onScroll($event)">
        @if (chat.isEmpty() && !chat.loadingConversation()) {
          <section class="empty-state fade-up">
            <div class="empty-logo"><app-icon name="sparkles" [size]="30" /></div>
            <h1>سلام! من <span class="accent">رایان‌ای‌آی</span> هستم</h1>
            <p>دستیار هوشمند فارسی‌زبان — بپرس، بنویس، کد بزن و ایده بساز.</p>

            @if (isDemoProvider()) {
              <button type="button" class="demo-banner" (click)="settingsOpen.set(true)">
                <span class="dot-demo"></span>
                حالت نمایشی فعال است — برای مدل‌های واقعی به مدیر سیستم بگو کلید API را تنظیم کند
              </button>
            }

            <div class="suggest-grid">
              @for (card of cards; track card.title) {
                <button type="button" class="suggest-card" (click)="useSuggestion(card.prompt)">
                  <span class="suggest-icon"><app-icon [name]="card.icon" [size]="19" /></span>
                  <span class="suggest-text">
                    <strong>{{ card.title }}</strong>
                    <small>{{ card.desc }}</small>
                  </span>
                </button>
              }
            </div>
          </section>
        } @else if (chat.loadingConversation()) {
          <div class="loading-msgs">
            <span class="spinner" style="color: var(--clay-500)"></span>
            <span>در حال بارگذاری گفت‌وگو…</span>
          </div>
        } @else {
          <div class="messages">
            @for (m of chat.messages(); track m.id; let last = $last) {
              @if (m.role === "user") {
                <article class="msg-row group fade-up">
                  <span class="msg-avatar user-avatar"><app-icon name="user" [size]="15" /></span>
                  <div class="msg-body user-body">
                    <div class="user-bubble">
                      @if (m.attachments.length > 0) {
                        <div class="attachments-preview">
                          @for (a of m.attachments; track a.name + $index) {
                            @if (a.isImage) {
                              <img [src]="a.content" [alt]="a.name" class="att-img" />
                            } @else {
                              <span class="att-chip"><app-icon name="file" [size]="13" /> {{ a.name }}</span>
                            }
                          }
                        </div>
                      }
                      <p class="user-text">{{ m.content }}</p>
                    </div>
                    <div class="msg-actions">
                      <button type="button" class="msg-btn" (click)="copy(m)" title="کپی">
                        <app-icon [name]="copiedId() === m.id ? 'check' : 'copy'" [size]="14" />
                      </button>
                    </div>
                  </div>
                </article>
              } @else {
                <article class="msg-row group fade-up">
                  <span class="msg-avatar ai-avatar"><app-icon name="sparkles" [size]="15" /></span>
                  <div class="msg-body">
                    @if (m.stopReason === "error") {
                      <div class="error-bubble" role="alert">
                        <app-icon name="alert" [size]="17" />
                        <div>
                          <strong>خطا در دریافت پاسخ</strong>
                          <p>{{ m.content || "ارتباط با سرویس هوش مصنوعی برقرار نشد." }}</p>
                        </div>
                      </div>
                    } @else if (m.content) {
                      <div class="md" [class.streaming-caret]="chat.streamingMessageId() === m.id" [innerHTML]="m.content | markdown" (click)="onMarkdownClick($event)"></div>
                    } @else if (chat.streamingMessageId() === m.id) {
                      <div class="typing-dots"><span></span><span></span><span></span></div>
                    }

                    @if (chat.streamingMessageId() !== m.id && m.content && m.stopReason !== "error") {
                      <div class="msg-actions">
                        <button type="button" class="msg-btn" (click)="copy(m)" title="کپی پاسخ">
                          <app-icon [name]="copiedId() === m.id ? 'check' : 'copy'" [size]="14" />
                        </button>
                        @if (last) {
                          <button type="button" class="msg-btn" (click)="chat.regenerate()" title="تولید دوباره" [disabled]="chat.busy()">
                            <app-icon name="refresh-cw" [size]="14" />
                          </button>
                        }
                        @if (m.model) {
                          <span class="msg-model ltr">{{ m.model }}</span>
                        }
                      </div>
                    }
                  </div>
                </article>
              }
            }

            @if (chat.busy() && chat.thinking()) {
              <article class="msg-row">
                <span class="msg-avatar thinking-avatar"><app-icon name="sparkles" [size]="15" /></span>
                <div class="msg-body">
                  <div class="thinking-box">
                    <strong>در حال فکر کردن…</strong>
                    <p>{{ chat.thinking() }}</p>
                  </div>
                </div>
              </article>
            }

            @if (chat.busy() && chat.streamingMessageId() === null) {
              <article class="msg-row">
                <span class="msg-avatar ai-avatar"><app-icon name="sparkles" [size]="15" /></span>
                <div class="msg-body"><div class="typing-dots"><span></span><span></span><span></span></div></div>
              </article>
            }
            <div #bottom class="bottom-anchor"></div>
          </div>
        }

        @if (showScrollDown()) {
          <button type="button" class="scroll-down" (click)="scrollToBottom(true)" aria-label="رفتن به پایین">
            <app-icon name="arrow-down" [size]="17" />
          </button>
        }
      </div>

      <!-- نوار ورودی -->
      <div class="composer-zone">
        <div class="composer-inner">
          @if (chat.isEmpty()) {
            <div class="quick-prompts no-scrollbar">
              @for (s of quick; track s) {
                <button type="button" class="quick-chip" (click)="useSuggestion(s)">{{ s }}</button>
              }
            </div>
          }

          <div
            class="composer"
            [class.dragging]="dragging()"
            (dragover)="onDragOver($event)"
            (dragleave)="dragging.set(false)"
            (drop)="onDrop($event)"
          >
            @if (pending().length > 0) {
              <div class="pending-row">
                @for (a of pending(); track a.id) {
                  <div class="pending-chip">
                    @if (a.isImage) {
                      <img [src]="a.content" [alt]="a.name" class="pending-img" />
                    } @else {
                      <span class="pending-file"><app-icon name="file" [size]="16" /></span>
                    }
                    <div class="pending-meta">
                      <strong>{{ a.name }}</strong>
                      <small>{{ formatBytes(a.size) }}</small>
                    </div>
                    <button type="button" class="pending-x" (click)="removeAttachment(a.id)" aria-label="حذف پیوست">
                      <app-icon name="x" [size]="12" />
                    </button>
                  </div>
                }
              </div>
            }

            <textarea
              #textarea
              class="composer-input"
              rows="1"
              [ngModel]="input()"
              (ngModelChange)="input.set($event); autoGrow()"
              (keydown)="onKeydown($event)"
              (paste)="onPaste($event)"
              placeholder="پیامت را اینجا بنویس… (Enter برای ارسال، Shift+Enter برای خط جدید)"
              aria-label="متن پیام"
            ></textarea>

            <div class="composer-bar">
              <div class="composer-tools">
                <button type="button" class="tool-btn" title="پیوست فایل یا تصویر" (click)="fileInput.click()">
                  <app-icon name="paperclip" [size]="18" />
                </button>
                <input #fileInput type="file" multiple hidden (change)="onFilesSelected($event)" />

                <div class="picker">
                  <button type="button" class="tool-chip" (click)="providerMenu.set(!providerMenu())" [title]="'سرویس هوش مصنوعی'">
                    <span class="picker-dot" [class.ok]="activeProviderConfigured()" [class.demo]="isDemoProvider()"></span>
                    {{ providerLabel() }}
                    <app-icon name="chevron-down" [size]="13" />
                  </button>
                  @if (providerMenu()) {
                    <div class="menu-backdrop" (click)="providerMenu.set(false)"></div>
                    <div class="menu">
                      @for (p of store.providers(); track p.id) {
                        <button type="button" class="menu-item" [class.active]="p.id === store.settings().provider" (click)="chooseProvider(p)">
                          <span class="picker-dot" [class.ok]="p.serverConfigured" [class.demo]="p.id === 'demo'"></span>
                          <span class="menu-item-text">{{ p.nameFa }}</span>
                          @if (!p.serverConfigured) {
                            <span class="badge badge-amber">کلید ثبت نشده</span>
                          }
                        </button>
                      }
                    </div>
                  }
                </div>

                <div class="picker hide-sm">
                  <button type="button" class="tool-chip" (click)="modelMenu.set(!modelMenu())" title="انتخاب مدل">
                    <app-icon name="zap" [size]="13" style="color: var(--clay-500)" />
                    <span class="ltr model-label">{{ store.settings().model }}</span>
                    <app-icon name="chevron-down" [size]="13" />
                  </button>
                  @if (modelMenu()) {
                    <div class="menu-backdrop" (click)="modelMenu.set(false)"></div>
                    <div class="menu menu-wide">
                      @for (m of currentModels(); track m) {
                        <button type="button" class="menu-item ltr mono" [class.active]="m === store.settings().model" (click)="chooseModel(m)">
                          {{ m }}
                        </button>
                      }
                      <button type="button" class="menu-item menu-item-settings" (click)="modelMenu.set(false); settingsOpen.set(true)">
                        تنظیمات پیشرفته…
                      </button>
                    </div>
                  }
                </div>

                <button type="button" class="tool-btn hide-sm" title="تنظیمات چت" (click)="settingsOpen.set(true)">
                  <app-icon name="settings" [size]="17" />
                </button>
              </div>

              <div class="composer-send">
                @if (chat.busy()) {
                  <button type="button" class="send-btn stop" (click)="chat.stop()" aria-label="توقف تولید" title="توقف">
                    <app-icon name="square" [size]="13" />
                  </button>
                } @else {
                  <button type="button" class="send-btn" (click)="send()" [disabled]="!canSend()" aria-label="ارسال پیام" title="ارسال (Enter)">
                    <app-icon name="arrow-up" [size]="18" />
                  </button>
                }
              </div>
            </div>
          </div>

          <p class="disclaimer">
            رایان‌ای‌آی ممکن است اشتباه کند — پاسخ‌های مهم را بررسی کن.
            @if (!activeProviderConfigured() && !isDemoProvider()) {
              — این سرویس‌دهنده روی سرور پیکربندی نشده است.
            }
          </p>
        </div>
      </div>
    </div>

    <!-- کشوی تنظیمات -->
    @if (settingsOpen()) {
      <div class="drawer-overlay" (click)="settingsOpen.set(false)" aria-hidden="true"></div>
      <aside class="drawer" role="dialog" aria-label="تنظیمات چت">
        <header class="drawer-head">
          <h3>تنظیمات چت</h3>
          <button type="button" class="mini-btn" (click)="settingsOpen.set(false)" aria-label="بستن">
            <app-icon name="x" [size]="17" />
          </button>
        </header>
        <div class="drawer-body">
          <div class="field">
            <label class="label" for="sys">دستور سیستم</label>
            <textarea id="sys" class="textarea" rows="6" [ngModel]="settings().systemPrompt" (ngModelChange)="store.updateSettings({ systemPrompt: $event })" placeholder="پیش‌فرض رایان‌ای‌آی استفاده می‌شود"></textarea>
            <small class="hint">شخصیت و قواعد پاسخ‌دهی را اینجا تعیین کن.</small>
          </div>

          <div class="field">
            <div class="row-between">
              <label class="label" for="temp">خلاقیت (Temperature)</label>
              <span class="value-chip ltr">{{ settings().temperature.toFixed(2) }}</span>
            </div>
            <input id="temp" type="range" min="0" max="1" step="0.05" [ngModel]="settings().temperature" (ngModelChange)="store.updateSettings({ temperature: +$event })" class="range" />
            <div class="range-labels"><span>دقیق</span><span>متعادل</span><span>خلاق</span></div>
          </div>

          <div class="field">
            <label class="label" for="maxtok">حداکثر طول پاسخ (Max Tokens)</label>
            <input id="maxtok" type="number" class="input ltr" min="64" max="32000" step="256" [ngModel]="settings().maxTokens" (ngModelChange)="store.updateSettings({ maxTokens: clampMaxTokens(+$event) })" dir="ltr" />
          </div>

          <label class="toggle-card">
            <span>
              <strong>حالت فکر کردن (Extended Thinking)</strong>
              <small>برای مدل‌های Claude 4+ — خلاصه‌ی استدلال مدل را قبل از پاسخ نشان می‌دهد.</small>
            </span>
            <input type="checkbox" [ngModel]="settings().thinking" (ngModelChange)="store.updateSettings({ thinking: $event })" />
          </label>

          <div class="drawer-note">
            <app-icon name="info" [size]="15" />
            <p>کلیدهای API روی سرور نگهداری می‌شوند و هرگز در مرورگر ذخیره نمی‌شوند. برای افزودن کلید با مدیر سیستم تماس بگیر.</p>
          </div>
        </div>
      </aside>
    }
  `,
  styles: `
    .chat-wrap {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      position: relative;
      overflow: hidden;
      background:
        radial-gradient(ellipse 70% 50% at 85% -10%, rgb(217 119 87 / 0.07), transparent),
        radial-gradient(ellipse 60% 45% at 10% 110%, rgb(231 181 155 / 0.09), transparent);
    }
    .chat-scroll {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      position: relative;
    }
    .empty-state {
      max-width: 780px;
      margin: 0 auto;
      padding: 48px 16px 20px;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
    }
    .empty-logo {
      width: 64px;
      height: 64px;
      border-radius: 20px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
      background: linear-gradient(135deg, var(--clay-400), var(--clay-600));
      box-shadow: 0 14px 36px rgb(194 95 64 / 0.3);
      margin-bottom: 18px;
    }
    .empty-state h1 {
      font-size: clamp(22px, 3.2vw, 30px);
      font-weight: 800;
      color: var(--ink-900);
    }
    .accent {
      color: var(--clay-600);
    }
    .empty-state > p {
      margin-top: 8px;
      font-size: 14px;
      color: var(--ink-500);
    }
    .demo-banner {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-top: 16px;
      padding: 7px 14px;
      border-radius: 999px;
      border: 1px solid #fde68a;
      background: #fffbeb;
      color: #92400e;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .demo-banner:hover {
      background: #fef3c7;
    }
    .dot-demo {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      background: var(--amber-500);
    }
    .suggest-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
      gap: 12px;
      width: 100%;
      margin-top: 28px;
    }
    .suggest-card {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      text-align: right;
      padding: 16px;
      border: 1px solid var(--cream-300);
      border-radius: 16px;
      background: white;
      box-shadow: var(--shadow-sm);
      transition: transform 0.15s, border-color 0.15s, box-shadow 0.15s;
    }
    .suggest-card:hover {
      transform: translateY(-2px);
      border-color: var(--clay-300);
      box-shadow: var(--shadow-md);
    }
    .suggest-icon {
      width: 40px;
      height: 40px;
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--clay-100);
      color: var(--clay-600);
      flex-shrink: 0;
      transition: background 0.15s, color 0.15s;
    }
    .suggest-card:hover .suggest-icon {
      background: var(--clay-500);
      color: white;
    }
    .suggest-text {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .suggest-text strong {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--ink-900);
    }
    .suggest-text small {
      font-size: 12px;
      color: var(--ink-500);
      line-height: 1.7;
    }
    .loading-msgs {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 60px 16px;
      color: var(--ink-400);
      font-size: 13px;
    }
    .messages {
      max-width: 780px;
      margin: 0 auto;
      padding: 24px 16px;
      display: flex;
      flex-direction: column;
      gap: 26px;
    }
    .msg-row {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .msg-avatar {
      width: 32px;
      height: 32px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
      flex-shrink: 0;
      margin-top: 2px;
    }
    .ai-avatar {
      background: linear-gradient(135deg, var(--clay-400), var(--clay-600));
      box-shadow: 0 3px 8px rgb(194 95 64 / 0.25);
    }
    .user-avatar {
      background: var(--ink-800);
    }
    .thinking-avatar {
      background: var(--cream-400);
      color: var(--ink-600);
    }
    .msg-body {
      flex: 1;
      min-width: 0;
    }
    .user-body {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
    }
    .user-bubble {
      max-width: 92%;
      background: var(--cream-200);
      border: 1px solid rgb(227 224 211 / 0.7);
      border-radius: 16px 16px 16px 4px;
      padding: 11px 15px;
      font-size: 0.95rem;
      line-height: 1.9;
      color: var(--ink-900);
    }
    .user-text {
      white-space: pre-wrap;
      word-break: break-word;
    }
    .attachments-preview {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 10px;
    }
    .att-img {
      max-height: 170px;
      max-width: 220px;
      border-radius: 12px;
      border: 1px solid var(--cream-300);
      object-fit: cover;
    }
    .att-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      border-radius: 10px;
      background: var(--cream-50);
      border: 1px solid var(--cream-300);
      font-size: 12px;
      font-weight: 500;
      color: var(--ink-700);
    }
    .msg-actions {
      display: flex;
      align-items: center;
      gap: 2px;
      margin-top: 6px;
      opacity: 0;
      transition: opacity 0.15s;
    }
    .msg-row:hover .msg-actions,
    .msg-row:focus-within .msg-actions {
      opacity: 1;
    }
    .msg-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      border-radius: 8px;
      border: none;
      background: transparent;
      color: var(--ink-400);
    }
    .msg-btn:hover {
      background: var(--cream-200);
      color: var(--ink-800);
    }
    .msg-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .msg-model {
      font-size: 11px;
      font-weight: 500;
      color: var(--ink-300);
      margin-inline-start: 4px;
    }
    .error-bubble {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: var(--red-600);
      border-radius: 16px 16px 4px 16px;
      padding: 12px 15px;
      font-size: 13.5px;
      line-height: 1.8;
    }
    .error-bubble strong {
      display: block;
      font-weight: 700;
    }
    .thinking-box {
      border: 1px solid var(--cream-300);
      background: var(--cream-100);
      border-radius: 16px;
      padding: 12px 15px;
      font-size: 12px;
      color: var(--ink-500);
      line-height: 1.8;
      max-height: 180px;
      overflow-y: auto;
    }
    .thinking-box strong {
      display: block;
      color: var(--ink-600);
      margin-bottom: 4px;
    }
    .thinking-box p {
      white-space: pre-wrap;
    }
    .bottom-anchor {
      height: 1px;
    }
    .scroll-down {
      position: sticky;
      bottom: 12px;
      left: 50%;
      transform: translateX(-50%);
      display: flex;
      align-items: center;
      justify-content: center;
      width: 38px;
      height: 38px;
      border-radius: 999px;
      border: 1px solid var(--cream-300);
      background: white;
      color: var(--ink-600);
      box-shadow: var(--shadow-md);
      z-index: 5;
    }
    .composer-zone {
      flex-shrink: 0;
      padding: 8px 12px 14px;
    }
    .composer-inner {
      max-width: 780px;
      margin: 0 auto;
    }
    .quick-prompts {
      display: flex;
      gap: 8px;
      overflow-x: auto;
      padding-bottom: 10px;
    }
    .quick-chip {
      flex-shrink: 0;
      padding: 8px 14px;
      border-radius: 12px;
      border: 1px solid var(--cream-300);
      background: white;
      font-size: 12.5px;
      font-weight: 500;
      color: var(--ink-700);
      box-shadow: var(--shadow-sm);
      transition: transform 0.15s, border-color 0.15s, background 0.15s;
    }
    .quick-chip:hover {
      transform: translateY(-2px);
      border-color: var(--clay-300);
      background: var(--clay-50);
      color: var(--clay-800);
    }
    .composer {
      position: relative;
      border: 1px solid var(--cream-300);
      border-radius: 18px;
      background: white;
      box-shadow: 0 8px 30px rgb(27 26 23 / 0.07);
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    .composer:focus-within {
      border-color: var(--clay-400);
      box-shadow: 0 0 0 4px rgb(217 119 87 / 0.1), 0 8px 30px rgb(27 26 23 / 0.07);
    }
    .composer.dragging {
      border-color: var(--clay-500);
      box-shadow: 0 0 0 4px rgb(217 119 87 / 0.2);
    }
    .pending-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      padding: 12px 14px 0;
    }
    .pending-chip {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 8px 6px 10px;
      border-radius: 12px;
      border: 1px solid var(--cream-300);
      background: var(--cream-100);
    }
    .pending-img {
      width: 38px;
      height: 38px;
      border-radius: 8px;
      object-fit: cover;
    }
    .pending-file {
      width: 38px;
      height: 38px;
      border-radius: 8px;
      background: var(--clay-100);
      color: var(--clay-600);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .pending-meta {
      display: flex;
      flex-direction: column;
      line-height: 1.4;
      max-width: 140px;
    }
    .pending-meta strong {
      font-size: 12px;
      font-weight: 600;
      color: var(--ink-800);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pending-meta small {
      font-size: 10.5px;
      color: var(--ink-400);
    }
    .pending-x {
      width: 22px;
      height: 22px;
      border-radius: 999px;
      border: none;
      background: white;
      color: var(--ink-400);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-shadow: var(--shadow-sm);
    }
    .pending-x:hover {
      background: #fee2e2;
      color: var(--red-600);
    }
    .composer-input {
      display: block;
      width: 100%;
      max-height: 220px;
      resize: none;
      border: none;
      background: transparent;
      padding: 14px 16px 6px;
      font-size: 0.95rem;
      line-height: 1.9;
      color: var(--ink-900);
    }
    .composer-input:focus {
      outline: none;
    }
    .composer-input::placeholder {
      color: var(--ink-300);
    }
    .composer-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 10px 10px;
    }
    .composer-tools {
      display: flex;
      align-items: center;
      gap: 2px;
      min-width: 0;
    }
    .tool-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 34px;
      height: 34px;
      border-radius: 10px;
      border: none;
      background: transparent;
      color: var(--ink-400);
    }
    .tool-btn:hover {
      background: var(--cream-200);
      color: var(--ink-800);
    }
    .picker {
      position: relative;
    }
    .tool-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      max-width: 190px;
      padding: 7px 10px;
      border-radius: 10px;
      border: none;
      background: transparent;
      font-size: 12px;
      font-weight: 600;
      color: var(--ink-600);
    }
    .tool-chip:hover {
      background: var(--cream-200);
    }
    .picker-dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      background: var(--ink-300);
      flex-shrink: 0;
    }
    .picker-dot.ok {
      background: var(--green-500);
    }
    .picker-dot.demo {
      background: #f59e0b;
    }
    .model-label {
      max-width: 130px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--ink-500);
    }
    .menu-backdrop {
      position: fixed;
      inset: 0;
      z-index: 40;
    }
    .menu {
      position: absolute;
      bottom: 100%;
      right: 0;
      margin-bottom: 8px;
      min-width: 230px;
      max-height: 290px;
      overflow-y: auto;
      background: white;
      border: 1px solid var(--cream-300);
      border-radius: 14px;
      padding: 6px;
      box-shadow: var(--shadow-lg);
      z-index: 50;
    }
    .menu-wide {
      width: 270px;
      left: 0;
      right: auto;
    }
    .menu-item {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 8px 10px;
      border-radius: 9px;
      border: none;
      background: transparent;
      font-size: 12.5px;
      font-weight: 500;
      color: var(--ink-700);
      text-align: right;
    }
    .menu-item:hover {
      background: var(--cream-200);
    }
    .menu-item.active {
      background: var(--clay-50);
      color: var(--clay-800);
      font-weight: 700;
    }
    .menu-item-text {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .menu-item-settings {
      margin-top: 4px;
      border-top: 1px solid var(--cream-200);
      border-radius: 0 0 9px 9px;
      color: var(--clay-700);
      font-weight: 700;
    }
    .mono {
      font-family: var(--font-mono);
      font-size: 11.5px;
      justify-content: flex-start;
    }
    .composer-send {
      flex-shrink: 0;
    }
    .send-btn {
      width: 36px;
      height: 36px;
      border-radius: 12px;
      border: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--clay-500);
      color: white;
      box-shadow: 0 2px 8px rgb(194 95 64 / 0.3);
      transition: background 0.15s, transform 0.1s;
    }
    .send-btn:hover:not(:disabled) {
      background: var(--clay-600);
    }
    .send-btn:active {
      transform: scale(0.95);
    }
    .send-btn:disabled {
      background: var(--cream-300);
      color: var(--ink-300);
      box-shadow: none;
      cursor: not-allowed;
    }
    .send-btn.stop {
      background: var(--ink-800);
      box-shadow: none;
    }
    .send-btn.stop:hover {
      background: var(--ink-950);
    }
    .disclaimer {
      text-align: center;
      font-size: 11px;
      color: var(--ink-400);
      margin-top: 8px;
    }
    .drawer-overlay {
      position: fixed;
      inset: 0;
      background: rgb(27 26 23 / 0.35);
      backdrop-filter: blur(2px);
      z-index: 80;
    }
    .drawer {
      position: fixed;
      inset-block: 0;
      left: 0;
      width: min(400px, 100vw);
      background: white;
      box-shadow: var(--shadow-lg);
      z-index: 90;
      display: flex;
      flex-direction: column;
      animation: slide-in 0.25s ease-out both;
    }
    @keyframes slide-in {
      from {
        transform: translateX(-24px);
        opacity: 0;
      }
    }
    .drawer-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 16px 18px;
      border-bottom: 1px solid var(--cream-300);
    }
    .drawer-head h3 {
      font-size: 15px;
      font-weight: 800;
    }
    .drawer-body {
      flex: 1;
      overflow-y: auto;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .field {
      display: flex;
      flex-direction: column;
    }
    .row-between {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .value-chip {
      font-family: var(--font-mono);
      font-size: 12px;
      font-weight: 700;
      color: var(--clay-700);
      background: var(--cream-200);
      padding: 1px 8px;
      border-radius: 7px;
    }
    .range {
      width: 100%;
      accent-color: var(--clay-500);
    }
    .range-labels {
      display: flex;
      justify-content: space-between;
      font-size: 10.5px;
      color: var(--ink-400);
      margin-top: 2px;
    }
    .hint {
      font-size: 11px;
      color: var(--ink-400);
      margin-top: 6px;
      line-height: 1.7;
    }
    .toggle-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      border: 1px solid var(--cream-300);
      border-radius: 14px;
      padding: 12px 14px;
      cursor: pointer;
    }
    .toggle-card strong {
      display: block;
      font-size: 13px;
      font-weight: 700;
      color: var(--ink-800);
    }
    .toggle-card small {
      display: block;
      font-size: 11px;
      color: var(--ink-400);
      line-height: 1.7;
      margin-top: 2px;
    }
    .toggle-card input {
      width: 18px;
      height: 18px;
      accent-color: var(--clay-500);
      flex-shrink: 0;
    }
    .drawer-note {
      display: flex;
      gap: 8px;
      align-items: flex-start;
      background: var(--cream-100);
      border-radius: 12px;
      padding: 12px;
      color: var(--ink-500);
      font-size: 11.5px;
      line-height: 1.8;
    }
    @media (max-width: 640px) {
      .hide-sm {
        display: none;
      }
      .messages {
        padding: 16px 12px;
      }
      .composer-zone {
        padding: 6px 8px 10px;
      }
    }
  `,
})
export class ChatPageComponent implements AfterViewChecked {
  protected readonly chat = inject(ChatService);
  protected readonly store = inject(AppStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  @ViewChild("scroll") private scrollEl?: ElementRef<HTMLDivElement>;
  @ViewChild("bottom") private bottomEl?: ElementRef<HTMLDivElement>;
  @ViewChild("textarea") private textareaEl?: ElementRef<HTMLTextAreaElement>;

  protected readonly input = signal("");
  protected readonly pending = signal<PendingAttachment[]>([]);
  protected readonly dragging = signal(false);
  protected readonly showScrollDown = signal(false);
  protected readonly copiedId = signal<string | null>(null);
  protected readonly providerMenu = signal(false);
  protected readonly modelMenu = signal(false);
  protected readonly settingsOpen = signal(false);
  protected readonly liveModels = signal<string[]>([]);

  private stickToBottom = true;
  private lastCount = 0;

  protected readonly cards = [
    { icon: "code", title: "نوشتن کد", desc: "تابع، اسکریپت یا کامپوننت کامل بنویس", prompt: "یک تابع پایتون برای محاسبه اعداد اول بنویس" },
    { icon: "pen", title: "نویسندگی", desc: "متن، ایمیل، کپشن و مقاله‌ی روان", prompt: "یک متن معرفی کوتاه برای یک کافه بنویس" },
    { icon: "bulb", title: "ایده‌پردازی", desc: "طوفان فکری برای پروژه و کسب‌وکار", prompt: "چند ایده برای اسم یک استارتاپ هوش مصنوعی بده" },
    { icon: "book", title: "توضیح مفاهیم", desc: "ساده و قدم‌به‌قدم یاد بگیر", prompt: "هوش مصنوعی را خیلی ساده توضیح بده" },
  ];

  protected readonly quick = [
    "یک تابع پایتون برای محاسبه اعداد اول بنویس",
    "(120 * 0.2) + 45 را حساب کن",
    "یک متن معرفی کوتاه برای یک کافه بنویس",
  ];

  protected readonly settings = this.store.settings;
  protected readonly canSend = computed(() => !this.chat.busy() && (this.input().trim().length > 0 || this.pending().length > 0));
  protected readonly providerLabel = computed(() => this.store.currentProvider()?.nameFa ?? "رایان‌ای‌آی");
  protected readonly isDemoProvider = computed(() => this.store.settings().provider === "demo");
  protected readonly activeProviderConfigured = computed(() => {
    const p = this.store.currentProvider();
    return p ? p.serverConfigured : false;
  });
  protected readonly currentModels = computed(() => {
    const live = this.liveModels();
    if (live.length > 0) return live;
    return this.store.currentProvider()?.models ?? [this.store.settings().model];
  });

  ngAfterViewChecked(): void {
    const count = this.chat.messages().length;
    const streaming = this.chat.streamingMessageId();
    if (count !== this.lastCount || streaming) {
      this.lastCount = count;
      if (this.stickToBottom) this.scrollToBottom(false);
    }
  }

  scrollToBottom(smooth: boolean): void {
    this.bottomEl?.nativeElement.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "end" });
  }

  onScroll(e: Event): void {
    const el = e.target as HTMLElement;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    this.stickToBottom = distance < 120;
    this.showScrollDown.set(distance > 260);
  }

  send(): void {
    if (!this.canSend()) return;
    const text = this.input().trim();
    const atts = this.pending().map(({ id: _id, ...a }) => a);
    this.input.set("");
    this.pending.set([]);
    this.stickToBottom = true;
    this.chat.send(text, atts);
    this.resetTextarea();
  }

  useSuggestion(text: string): void {
    this.input.set(text);
    this.send();
  }

  onKeydown(e: KeyboardEvent): void {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      this.send();
    }
  }

  onPaste(e: ClipboardEvent): void {
    const files = e.clipboardData?.files;
    if (files && files.length > 0) {
      const images = Array.from(files).filter((f) => f.type.startsWith("image/"));
      if (images.length > 0) {
        e.preventDefault();
        void this.addFiles(images);
      }
    }
  }

  onDragOver(e: DragEvent): void {
    e.preventDefault();
    this.dragging.set(true);
  }

  onDrop(e: DragEvent): void {
    e.preventDefault();
    this.dragging.set(false);
    if (e.dataTransfer?.files?.length) void this.addFiles(Array.from(e.dataTransfer.files));
  }

  onFilesSelected(e: Event): void {
    const input = e.target as HTMLInputElement;
    if (input.files?.length) void this.addFiles(Array.from(input.files));
    input.value = "";
  }

  private async addFiles(files: File[]): Promise<void> {
    const next: PendingAttachment[] = [];
    for (const file of files) {
      if (file.size > 8 * 1024 * 1024) {
        this.toast.error(`فایل «${file.name}» بزرگ‌تر از ۸ مگابایت است`);
        continue;
      }
      try {
        const att = await this.toAttachment(file);
        next.push({ ...att, id: crypto.randomUUID() });
      } catch {
        this.toast.error(`خواندن فایل «${file.name}» ناموفق بود`);
      }
    }
    if (next.length) this.pending.update((list) => [...list, ...next]);
  }

  private async toAttachment(file: File): Promise<Attachment> {
    const mime = file.type || "";
    const isImage = mime.startsWith("image/");
    if (isImage) {
      const content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("read error"));
        reader.readAsDataURL(file);
      });
      return { name: file.name, mime, size: file.size, content, isImage: true };
    }
    const content = await file.text().catch(() => "");
    return {
      name: file.name,
      mime: mime || "text/plain",
      size: file.size,
      content: content.slice(0, 100_000) || "(محتوای این فایل قابل خواندن به‌صورت متنی نیست)",
      isImage: false,
    };
  }

  removeAttachment(id: string): void {
    this.pending.update((list) => list.filter((a) => a.id !== id));
  }

  chooseProvider(p: ProviderInfo): void {
    this.store.updateSettings({ provider: p.id, model: p.models[0] ?? "" });
    this.providerMenu.set(false);
    this.liveModels.set([]);
    void this.api
      .post<{ models: Array<{ id: string }> }>("/api/models", { provider: p.id })
      .then((res) => {
        const ids = res.models.map((m) => m.id);
        if (ids.length) {
          this.liveModels.set(ids);
          if (!ids.includes(this.store.settings().model)) {
            this.store.updateSettings({ model: ids[0]! });
          }
        }
      })
      .catch(() => undefined);
    this.toast.show(`سرویس‌دهنده به «${p.nameFa}» تغییر کرد`, "info");
  }

  chooseModel(model: string): void {
    this.store.updateSettings({ model });
    this.modelMenu.set(false);
  }

  clampMaxTokens(n: number): number {
    if (!Number.isFinite(n)) return 4096;
    return Math.max(64, Math.min(32_000, Math.round(n)));
  }

  copy(m: Message): void {
    void navigator.clipboard
      .writeText(m.content)
      .then(() => {
        this.copiedId.set(m.id);
        window.setTimeout(() => this.copiedId.set(null), 1600);
      })
      .catch(() => this.toast.error("کپی ناموفق بود"));
  }

  onMarkdownClick(e: Event): void {
    const target = e.target as HTMLElement;
    const btn = target.closest(".code-copy") as HTMLButtonElement | null;
    if (!btn) return;
    const code = decodeURIComponent(btn.dataset["code"] ?? "");
    void navigator.clipboard
      .writeText(code)
      .then(() => {
        const original = btn.textContent;
        btn.textContent = "کپی شد";
        this.toast.success("کد کپی شد");
        window.setTimeout(() => (btn.textContent = original), 1500);
      })
      .catch(() => undefined);
  }

  formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  private autoGrow(): void {
    requestAnimationFrame(() => {
      const el = this.textareaEl?.nativeElement;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
    });
  }

  private resetTextarea(): void {
    const el = this.textareaEl?.nativeElement;
    if (el) el.style.height = "auto";
  }

  @HostListener("document:keydown.escape")
  onEscape(): void {
    if (this.providerMenu() || this.modelMenu()) {
      this.providerMenu.set(false);
      this.modelMenu.set(false);
      return;
    }
    if (this.settingsOpen()) {
      this.settingsOpen.set(false);
      return;
    }
    if (this.chat.busy()) this.chat.stop();
  }

}
