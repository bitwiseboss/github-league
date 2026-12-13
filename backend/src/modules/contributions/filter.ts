export type GitHubContribution={nodeId:string;repository:{ownerLogin:string};authorLogin:string}
export const excludeSelfOwned=<T extends GitHubContribution>(items:T[])=>items.filter(item=>item.repository.ownerLogin.toLowerCase()!==item.authorLogin.toLowerCase())
