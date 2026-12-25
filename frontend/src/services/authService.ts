import type {
  AuthResponse,
  LoginPayload,
  SafeUser,
  SignupPayload,
} from '../types/auth';
import { apiClient } from './apiClient';

export async function loginRequest(payload: LoginPayload): Promise<AuthResponse> {
  const response = await apiClient.post<AuthResponse>('/auth/login', payload);
  return response.data;
}

export async function signupRequest(payload: SignupPayload): Promise<AuthResponse> {
  const response = await apiClient.post<AuthResponse>('/auth/signup', payload);
  return response.data;
}

export async function fetchCurrentUser(token: string): Promise<SafeUser> {
  const response = await apiClient.get<SafeUser>('/auth/me', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  return response.data;
}
