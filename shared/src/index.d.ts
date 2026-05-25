export interface ImplementRequest {
    type: 'implement';
    plan: string;
    nodeId: string;
    nodeName: string;
    nodeType: string;
}
export interface OutputMessage {
    type: 'output';
    chunk: string;
}
export interface DoneMessage {
    type: 'done';
    exitCode: number;
}
export interface ErrorMessage {
    type: 'error';
    message: string;
}
export interface ConnectedMessage {
    type: 'connected';
}
export type ServerMessage = ConnectedMessage | OutputMessage | DoneMessage | ErrorMessage;
export interface PlanGeneratedMessage {
    type: 'PLAN_GENERATED';
    plan: string;
    nodeId: string;
    nodeName: string;
    nodeType: string;
}
export interface ImplementDoneMessage {
    type: 'IMPLEMENT_DONE';
}
export interface ImplementErrorMessage {
    type: 'IMPLEMENT_ERROR';
    error: string;
}
export type UiToPluginMessage = ImplementDoneMessage | ImplementErrorMessage;
