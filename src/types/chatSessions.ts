import { ChatMessageItem } from '../components/ChatMessage';

export interface ProjectItem {
  id: string;
  name: string;
  description?: string;
  goal?: string; // Goal, purpose, or shared values for grouping chats
  customInstructions?: string; // Specific constraints/context default for chats in this project
  colorTag?: 'white' | 'blue' | 'emerald' | 'amber' | 'purple' | 'rose';
  createdAt: string;
  updatedAt: string;
}

export interface ChatSession {
  id: string;
  title: string;
  projectId?: string | null;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessageItem[];
  pinned?: boolean;
}
