// Kullanıcıya gösterilebilecek anlaşılır hata sınıfı (Z9).
export class AppError extends Error {
  constructor(userMessage, { details = null, cause = null } = {}) {
    super(userMessage);
    this.name = 'AppError';
    this.userMessage = userMessage;
    this.details = details;
    if (cause) this.cause = cause;
  }
}
