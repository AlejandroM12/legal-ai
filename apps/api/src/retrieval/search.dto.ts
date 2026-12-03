import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class SearchDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  query!: string;

  @IsOptional()
  @IsUUID()
  documentId?: string;

  /** Limita la búsqueda a varios documentos propios (los ajenos no devuelven nada). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  documentIds?: string[];

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  limit?: number;
}
