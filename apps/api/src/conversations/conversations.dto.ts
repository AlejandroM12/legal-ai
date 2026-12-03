import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateConversationDto {
  @IsOptional()
  @IsUUID()
  workspaceId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  documentIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;
}

export class RenameConversationDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title!: string;
}

export class SendMessageDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  question?: string;

  /** Cambia el alcance de la conversación a partir de este mensaje. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  documentIds?: string[];

  /** Vuelve a responder la última pregunta, reemplazando la respuesta anterior. */
  @IsOptional()
  @IsBoolean()
  regenerate?: boolean;
}
