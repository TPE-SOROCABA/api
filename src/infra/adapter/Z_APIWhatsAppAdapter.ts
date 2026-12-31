import axios from "axios";
import { WhatsAppAdapter, WhatsAppAdapterSendMessage, WhatsAppAdapterSendButtonMessage, WhatsAppAdapterSendButtonOTP, ButtonAction } from "../../interface/WhatsAppAdapter";

const { Z_API_URL, INSTANCE_ID, INSTANCE_TOKEN, USER_TOKEN_ID } = process.env;

type Z_ApiInput = {
  phone: string;
  message: string;
  title: string;
  delayMessage?: number;
};

export class Z_APIWhatsAppAdapter implements WhatsAppAdapter {
  private formatPhone(phone: string): string {
    if (phone.includes("-") || phone.includes("group")) {
      return phone;
    }
    return "55" + phone;
  }

  private isLocalMockUrl(url: string): boolean {
    return url.includes("localhost") || url.includes("127.0.0.1") || url.includes("zapi-mock");
  }

  private getBaseUrl(): string {
    return process.env.Z_API_URL || Z_API_URL || "";
  }

  private isMockedOrBlocked(): boolean {
    const url = this.getBaseUrl();
    if (this.isLocalMockUrl(url)) {
      return false; // deixa chamar o servidor mock HTTP local
    }
    if (process.env.NODE_ENV === "local" && process.env.ALLOW_REAL_ZAPI !== "true") {
      return true;
    }
    return !url || url.includes("mock");
  }

  async sendMessage({ phone, message, title, delayMessage }: WhatsAppAdapterSendMessage) {
    if (this.isMockedOrBlocked()) {
      console.log(`[Z_API-MOCK] Bloqueado envio real em modo local para ${this.formatPhone(phone)}: ${title || message.slice(0, 60)}`);
      return;
    }
    const data: any = {
      message: message,
      phone: this.formatPhone(phone),
      title,
      delayMessage: delayMessage || Math.floor(Math.random() * 8) + 3 // Aleatório entre 3 e 10 segundos
    };

    for (const key in data) {
      if (!data[key]) {
        delete data[key];
      }
    }

    const options = {
      method: "POST",
      url: `${this.getBaseUrl()}/${process.env.INSTANCE_ID || INSTANCE_ID}/token/${process.env.INSTANCE_TOKEN || INSTANCE_TOKEN}/send-text`,
      headers: {
        "Content-Type": "application/json",
        "client-token": process.env.USER_TOKEN_ID || USER_TOKEN_ID,
      },
      data: data,
    };

    try {
      const response = await axios.request(options);
      console.log(`Sending to ${phone} using Z_API, response: ${JSON.stringify(response?.data, null, 2)}`);
    } catch (error: any) {
      console.error(`Error sending message to ${phone} using Z_API:`, error.response?.data || error.message);
      const status = error.response?.status || 500;
      const customError: any = new Error(error.response?.data?.message || "Internal server error");
      customError.status = status;
      throw customError;
    }
  }

  async sendButtonMessage({ phone, message, title, footer, buttonActions, delayMessage }: WhatsAppAdapterSendButtonMessage) {
    if (this.isMockedOrBlocked()) {
      console.log(`[Z_API-MOCK] Bloqueado envio de botão em modo local para ${this.formatPhone(phone)}: ${title || message.slice(0, 60)}`);
      return;
    }
    const data: any = {
      phone: this.formatPhone(phone),
      message: message,
      buttonActions: buttonActions,
      delayMessage: delayMessage || Math.floor(Math.random() * 8) + 3 // Aleatório entre 3 e 10 segundos
    };

    // Adiciona campos opcionais se fornecidos
    if (title) {
      data.title = title;
    }
    if (footer) {
      data.footer = footer;
    }

    const options = {
      method: "POST",
      url: `${this.getBaseUrl()}/${process.env.INSTANCE_ID || INSTANCE_ID}/token/${process.env.INSTANCE_TOKEN || INSTANCE_TOKEN}/send-button-actions`,
      headers: {
        "Content-Type": "application/json",
        "client-token": process.env.USER_TOKEN_ID || USER_TOKEN_ID,
      },
      data: data,
    };

    try {
      const response = await axios.request(options);
      console.log(`Sending button message to ${phone} using Z_API, response: ${JSON.stringify(response?.data, null, 2)}`);
    } catch (error: any) {
      console.error(`Error sending button message to ${phone} using Z_API:`, error.response?.data || error.message);
      const status = error.response?.status || 500;
      const customError: any = new Error(error.response?.data?.message || "Internal server error");
      customError.status = status;
      throw customError;
    }
  }

  async sendButtonOTP({ phone, message, code, buttonText, delayMessage }: WhatsAppAdapterSendButtonOTP) {
    if (this.isMockedOrBlocked()) {
      console.log(`[Z_API-MOCK] Bloqueado envio de OTP em modo local para ${this.formatPhone(phone)}`);
      return;
    }
    const data: any = {
      phone: this.formatPhone(phone),
      message: message,
      code: code,
      buttonText: buttonText || "Copiar Código",
      delayMessage: delayMessage || Math.floor(Math.random() * 8) + 3
    };

    const options = {
      method: "POST",
      url: `${this.getBaseUrl()}/${process.env.INSTANCE_ID || INSTANCE_ID}/token/${process.env.INSTANCE_TOKEN || INSTANCE_TOKEN}/send-button-otp`,
      headers: {
        "Content-Type": "application/json",
        "client-token": process.env.USER_TOKEN_ID || USER_TOKEN_ID,
      },
      data: data,
    };

    try {
      const response = await axios.request(options);
      console.log(`Sending OTP to ${phone} using Z_API, response: ${JSON.stringify(response?.data, null, 2)}`);
    } catch (error: any) {
      console.error(`Error sending OTP to ${phone} using Z_API:`, error.response?.data || error.message);
      const status = error.response?.status || 500;
      const customError: any = new Error(error.response?.data?.message || "Internal server error");
      customError.status = status;
      throw customError;
    }
  }
}
